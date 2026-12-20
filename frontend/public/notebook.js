export function createNotebookTools(html) {
  const inkNames = {
    underline: '下划线', wave: '波浪线', yellow: '黄色高亮',
    mint: '绿色高亮', sky: '蓝色高亮', rose: '粉色高亮'
  };
  const colors = { default: '默认', mint: '绿色', sky: '蓝色', yellow: '黄色', rose: '粉色', lavender: '紫色' };
  const inkKinds = Object.keys(inkNames);
  const highlights = ['yellow', 'mint', 'sky', 'rose'];
  const block = (text = '', marks = []) => ({ text, marks });

  function draftFromNote({ summary, sections, appearance }) {
    const marks = appearance?.marks ?? {};
    return {
      summary: block(summary, marks.summary),
      sections: sections.map((section, i) => ({
        title: block(section.title, marks[`${i}.title`]),
        points: section.points.map((text, j) => block(text, marks[`${i}.point.${j}`])),
        startSeconds: section.startSeconds,
        color: appearance?.branchColors?.[i] ?? 'default'
      }))
    };
  }

  function formatText({ text, marks }) {
    const events = new Map();
    const active = new Map();
    for (const mark of marks) {
      if (!Object.hasOwn(inkNames, mark.ink) || mark.start < 0 || mark.end > text.length || mark.start >= mark.end) continue;
      for (const [offset, delta] of [[mark.start, 1], [mark.end, -1]]) {
        if (!events.has(offset)) events.set(offset, []);
        events.get(offset).push([mark.ink, delta]);
      }
    }
    let output = '', previous = 0;
    const append = end => {
      if (end === previous) return;
      const value = html(text.slice(previous, end));
      const inks = inkKinds.filter(ink => active.get(ink) > 0);
      output += inks.length
        ? `<span data-note-ink="${inks.join(' ')}" class="${inks.map(ink => `ink-${ink}`).join(' ')}">${value}</span>`
        : value;
      previous = end;
    };
    for (const offset of [...events.keys()].sort((a, b) => a - b)) {
      append(offset);
      for (const [ink, delta] of events.get(offset)) active.set(ink, (active.get(ink) ?? 0) + delta);
    }
    append(text.length);
    return output;
  }

  function editable(enabled, label, field) {
    return enabled
      ? ` contenteditable="plaintext-only" spellcheck="false" data-note-block="${field}" role="textbox" aria-label="${label}"${field === 'summary' ? ' aria-multiline="true"' : ''}`
      : '';
  }

  function penIcon(ink) {
    const plain = ink === 'underline' || ink === 'wave';
    const tool = ink === 'clear' ? `
      <g transform="rotate(40 20 19)">
        <rect x="12" y="5" width="16" height="27" rx="4" fill="#ffc4ce" stroke="#a94571"/>
        <path d="M12 16h16v10H12z" fill="#79a6ff" stroke="#3561bf"/>
        <path d="M15 8v20" stroke="white" opacity=".72" stroke-width="2"/>
        <path d="M25 8v20" stroke="#823158" opacity=".12" stroke-width="3"/>
      </g>
      <path d="M18 35h14m-1-5h2m-7 2h1" stroke="#5e7091" stroke-width="2"/>` :
      plain ? `
      <g transform="rotate(42 20 18)">
        <path d="M16 4q0-2 2-2h4q2 0 2 2v18h-8z" fill="currentColor"/>
        <path d="M16 7h8m-8 13h8" stroke="#153b85" stroke-width="1"/>
        <path d="M18 4v15" stroke="#fff" stroke-opacity=".7" stroke-width="1.7"/>
        <path d="M22.5 4v15" stroke="#103978" stroke-opacity=".2" stroke-width="2"/>
        <path d="M16 22h8l-4 9z" fill="#d1e1fa" stroke="#375282"/>
        <path d="M20 27v5" stroke="#162e59" stroke-width="2"/>
      </g>
      <path d="${ink === 'wave' ? 'M4 35q3-5 6 0t6 0 6 0 6 0 6 0' : 'M5 35h30'}" stroke="currentColor" stroke-width="2.4"/>` : `
      <path d="M5 34h29" stroke="currentColor" stroke-width="5" opacity=".82"/>
      <g transform="rotate(42 20 18)">
        <path d="M16 27h8v5l-8 3z" fill="var(--tip)"/>
        <path d="M13 6q0-3 3-3h8q3 0 3 3v16l-3 5h-8l-3-5z" fill="currentColor" stroke="var(--tip)"/>
        <path d="M16 6v14" stroke="#fff" opacity=".8" stroke-width="2.4"/>
        <path d="M24 5v15" stroke="var(--tip)" opacity=".3" stroke-width="4"/>
        <path d="M13 21h14l-3 6h-8z" fill="#eff6ff" stroke="#415171"/>
        <path d="M14 8h12" stroke="var(--tip)" stroke-width="1"/>
        <path d="M18 5h5" stroke="#fff" opacity=".55"/>
      </g>`;
    return `<svg viewBox="0 0 40 40" aria-hidden="true" stroke="none" fill="none">${tool}</svg>`;
  }

  function stationery(isMap) {
    const tools = { ...inkNames, clear:'清除标注' };
    return `<div class="note-stationery" role="group" aria-label="笔记编辑工具">
      <div class="stationery-inks" role="group" aria-label="文字标注">
        ${Object.entries(tools).map(([ink,label]) =>
          `<button class="ink-button" type="button" data-ink="${ink}" aria-label="${label}" title="${label}">${penIcon(ink)}</button>`).join('')}
      </div>
      <div class="stationery-history">
        <button type="button" data-history-step="undo" aria-label="撤销" aria-keyshortcuts="Control+z Meta+z" title="撤销 (Ctrl+Z)" disabled>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 4-6 6 6 6M4 10h10a6 6 0 0 1 6 6v3"/></svg>
        </button>
        <button type="button" data-history-step="redo" aria-label="重做" aria-keyshortcuts="Control+y Control+Shift+z Meta+Shift+z" title="重做 (Ctrl+Y)" disabled>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 6 6-6 6M20 10H10a6 6 0 0 0-6 6v3"/></svg>
        </button>
      </div>
      <span id="stationery-hint" role="status">选中文字后标注</span>
      <div class="stationery-actions">
        <button class="secondary" type="button" data-append-section>${isMap ? '＋ 添加分支' : '＋ 添加章节'}</button>
        <button class="secondary" type="button" data-discard-edit>取消</button>
        <button class="primary" type="button" data-save-inline>保存修改</button>
      </div>
      <p class="form-error" id="study-save-error" role="alert" hidden></p>
    </div>`;
  }

  function readChange(field, current) {
    // Only copy the changed branch. Other blocks can be shared by undo snapshots.
    const kind = field.dataset.noteBlock;
    if (kind === 'summary') return { ...current, summary:collect(field) };
    const index = Number(field.closest('[data-inline-section]').dataset.inlineSection);
    const sections = current.sections.slice();
    const section = sections[index] = { ...sections[index] };
    if (kind === 'title') section.title = collect(field);
    else if (kind === 'point') {
      section.points = section.points.slice();
      const item = field.closest('li');
      section.points[Array.prototype.indexOf.call(item.parentNode.children, item)] = collect(field);
    } else if (field.matches('[data-inline-time]')) {
      section.startSeconds = field.validity.badInput ? NaN : field.value === '' ? null : Number(field.value);
    } else if (field.matches('[data-inline-color]')) {
      section.color = field.value;
    }
    return { ...current, sections };
  }

  function renderNotebook(note, { tab, editing, courseTitle, timeLink, hasVideo }) {
    const isMap = tab === 'map';
    const branches = note.sections.map((section, i) => {
      const color = Object.hasOwn(colors, section.color) ? section.color : 'default';
      const position = editing
        ? `<label class="inline-position">定位（秒）<input data-inline-time type="number" min="0" max="3600" step="1" value="${section.startSeconds ?? ''}"></label>`
        : timeLink(section.startSeconds);
      return `<section class="${isMap ? 'map-branch' : 'note-section'}${editing ? ' inline-editing' : ''}" data-inline-section="${i}" data-branch-color="${color}">
        <div class="section-heading"><h3${editable(editing, '章节标题', 'title')}>${formatText(section.title)}</h3>${position}</div>
        <ul>${section.points.map((point, j) => `<li><span${editable(editing, `要点 ${j + 1}`, 'point')}>${formatText(point)}</span>
          ${editing && section.points.length > 1 ? `<button type="button" class="text-button danger-text point-remove" data-remove-point="${j}" aria-label="删除要点 ${j + 1}">×</button>` : ''}</li>`).join('')}</ul>
        ${editing ? `<div class="inline-branch-actions">
          <button class="text-button" type="button" data-append-point>＋ 要点</button>
          ${hasVideo ? '<button class="text-button" type="button" data-use-position>使用视频当前时间</button>' : ''}
          ${isMap ? `<label>分支颜色 <select data-inline-color aria-label="分支颜色">${Object.entries(colors).map(([value, label]) =>
            `<option value="${value}"${color === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>` : ''}
          ${note.sections.length > 1 ? `<button class="text-button danger-text" type="button" data-remove-section>${isMap ? '删除分支' : '删除章节'}</button>` : ''}
        </div>` : ''}</section>`;
    }).join('');
    if (isMap) {
      const tree = `<div class="study-map${editing ? ' editing' : ''}" aria-label="课程主题和要点">
        ${editing ? '' : '<svg class="map-links" aria-hidden="true"></svg>'}
        <div class="map-root"><small>课程主题</small><strong>${html(courseTitle)}</strong></div>
        <div class="map-branches">${branches}</div>
      </div>`;
      if (editing) return stationery(true) + tree;
      return `<div class="map-tools"><span>导图与正文独立保存</span>
        <div class="map-buttons" role="group" aria-label="导图缩放">
          <button class="secondary" data-zoom="-10" aria-label="缩小">−</button>
          <button class="secondary" data-zoom="reset" title="恢复原始大小并回到开头">100%</button>
          <button class="secondary" data-zoom="10" aria-label="放大">＋</button>
        </div></div><div class="map-viewport" tabindex="0" aria-label="思维导图画布">${tree}</div>`;
    }
    return `${editing ? stationery(false) : ''}
      <section class="note-summary${editing ? ' inline-editing' : ''}"><h3>课程摘要</h3>
        <p${editable(editing, '课程摘要', 'summary')}>${formatText(note.summary)}</p></section>${branches}`;
  }

  function collect(element) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const byInk = new Map();
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = text.length;
      text += node.data;
      const span = node.parentElement.closest('[data-note-ink]');
      if (text.length === start || !span || !element.contains(span)) continue;
      for (const ink of span.dataset.noteInk.split(' ')) {
        if (!Object.hasOwn(inkNames, ink)) continue;
        if (!byInk.has(ink)) byInk.set(ink, []);
        const series = byInk.get(ink);
        const last = series.at(-1);
        if (last?.end === start) last.end = text.length;
        else series.push({ start, end: text.length, ink });
      }
    }
    return block(text, [...byInk.values()].flat());
  }

  function readDraft(panel, current) {
    const summary = panel.querySelector('[data-note-block="summary"]');
    return {
      summary: summary ? collect(summary) : current.summary,
      sections: [...panel.querySelectorAll('[data-inline-section]')].map(section => {
        const time = section.querySelector('[data-inline-time]');
        return {
          title: collect(section.querySelector('[data-note-block="title"]')),
          points: [...section.querySelectorAll('[data-note-block="point"]')].map(collect),
          startSeconds: time.validity.badInput ? NaN : time.value === '' ? null : Number(time.value),
          color: section.dataset.branchColor
        };
      })
    };
  }

  function normalized(field) {
    const from = field.text.length - field.text.trimStart().length;
    const to = field.text.trimEnd().length;
    return block(field.text.slice(from, to), field.marks
      .filter(mark => Math.max(mark.start, from) < Math.min(mark.end, to))
      .map(mark => ({ start: Math.max(mark.start, from) - from, end: Math.min(mark.end, to) - from, ink: mark.ink })));
  }

  function revision(draft, version, isMap) {
    const marks = {};
    const take = (key, value) => {
      if (value.marks.length) marks[key] = value.marks;
      return value.text;
    };
    const sections = draft.sections.map((section, i) => ({
      title: take(`${i}.title`, normalized(section.title)),
      points: section.points.map(normalized).filter(point => point.text).map((point, j) => take(`${i}.point.${j}`, point)),
      startSeconds: section.startSeconds
    }));
    const summary = take('summary', normalized(draft.summary));
    if ((!isMap && (!summary || summary.length > 60000)) || !sections.length || sections.length > 600 ||
        sections.some(section => !section.title || section.title.length > 200 || !section.points.length ||
          section.points.length > 25 || section.points.some(text => text.length > 1200) ||
          (section.startSeconds !== null && (!Number.isInteger(section.startSeconds) ||
            section.startSeconds < 0 || section.startSeconds > 3600)))) {
      throw new Error('请填写摘要、每个标题和至少一条要点。定位时间请填 0–3600 秒，可留空。');
    }
    return { version, ...(isMap ? {} : { summary }), sections,
      appearance: { marks, branchColors: draft.sections.map(section => section.color) } };
  }

  function selection(panel, includeCaret = false) {
    const current = window.getSelection();
    if (!current?.rangeCount || (!includeCaret && current.isCollapsed)) return null;
    const range = current.getRangeAt(0);
    const container = node => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest('[data-note-block]');
    const field = container(range.startContainer);
    if (!field || !panel.contains(field) || field !== container(range.endContainer)) return null;
    const offset = (node, count) => {
      const prefix = document.createRange();
      prefix.selectNodeContents(field);
      prefix.setEnd(node, count);
      return prefix.toString().length;
    };
    const start = offset(range.startContainer, range.startOffset);
    const end = offset(range.endContainer, range.endOffset);
    return includeCaret || end > start ? { field, start, end } : null;
  }

  function setSelection(element, start, end) {
    const point = position => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (position <= node.length) return [node, position];
        position -= node.length;
      }
      return [element, element.childNodes.length];
    };
    const range = document.createRange();
    range.setStart(...point(start));
    range.setEnd(...point(end));
    element.focus({preventScroll:true});
    const current = window.getSelection();
    current.removeAllRanges();
    current.addRange(range);
  }

  function applyInk(panel, target, ink) {
    if (!target?.field.isConnected || !panel.contains(target.field)) return false;
    const { field, start, end } = target;
    const item = collect(field);
    if (end > item.text.length) return false;
    if (ink === 'clear' && !item.marks.some(mark => mark.end > start && mark.start < end)) return false;
    const replacements = ink === 'clear' ? inkKinds : highlights.includes(ink) ? highlights : ['underline', 'wave'];
    const toggleOff = item.marks.some(mark => mark.ink === ink && mark.start <= start && mark.end >= end);
    const result = [];
    for (const mark of item.marks) {
      if (!replacements.includes(mark.ink) || mark.end <= start || mark.start >= end) result.push(mark);
      else {
        if (mark.start < start) result.push({ ...mark, end: start });
        if (mark.end > end) result.push({ ...mark, start: end });
      }
    }
    if (ink !== 'clear' && !toggleOff) result.push({ start, end, ink });
    field.innerHTML = formatText(block(item.text, result));
    setSelection(field, start, end);
    return true;
  }

  function insertText(field, text) {
    const current = window.getSelection();
    if (!current?.rangeCount) return;
    const range = current.getRangeAt(0);
    if (!field.contains(range.startContainer) || !field.contains(range.endContainer)) return;
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    current.removeAllRanges();
    current.addRange(range);
  }

  function blankSection() {
    return { title: block(), points: [block()], startSeconds: null, color: 'default' };
  }
  return { block, draftFromNote, renderNotebook, readDraft, readChange, revision, selection, setSelection, applyInk, insertText, blankSection };
}
