function activityPlot(rows, count, escapeHTML) {
  const height = 180;
  const step = 900 / rows.length;
  const peak = Math.max(1, ...rows.flatMap(row => [count(row.totalTasks),count(row.succeededTasks)]));
  const tick = Math.ceil(peak / 3);
  const ceiling = tick * Math.min(3, peak);
  const y = value => height * (1 - count(value)/ceiling);
  const points = rows.map((row,i)=>`${(i+.5)*step},${y(row.totalTasks)}`).join(' ');
  const grid = [], labels = [];
  for (let n = 0; n <= ceiling; n+=tick) {
    grid.push(`<path d="M0 ${y(n)}H900" stroke="#e4edf9" stroke-width="1" stroke-dasharray="4 4"/>`);
    labels.push(`<span class="axis" data-level="${n/ceiling}">${n}</span>`);
  }
  const bars = rows.map((row,i)=>{
    const w = Math.min(26,step*.4);
    return `<rect x="${(i+.5)*step-w/2}" width="${w}" y="${y(row.succeededTasks)}" height="${height-y(row.succeededTasks)}" rx="3" fill="#75d2ff"/>
      <circle cx="${(i+.5)*step}" cy="${y(row.totalTasks)}" r="3" fill="#2563ff" stroke="#fff" stroke-width="1.5"/>`;
  }).join('');
  const targets = rows.map((row,i)=>{
    const date = escapeHTML(row.date);
    const tooltip = `${date} · UTC<br>任务总数 ${count(row.totalTasks)}<br>已完成 ${count(row.succeededTasks)}<br>失败 ${count(row.failedTasks)}`;
    return `<span tabindex="0" class="plot-day ${i>=rows.length/2?'end':''}">
      <span class="tip">${tooltip}</span>
      ${i%Math.ceil(rows.length/7)===0?`<span class="plot-date">${date.slice(5)}</span>`:''}</span>`;
  }).join('');
  return `<div class="trend-plot"><div class="trend-legend"><span>任务总数</span><span>完成任务</span></div>
    <div class="plot-area">
      ${labels.join('')}
      <svg aria-hidden="true" viewBox="0 0 900 180" preserveAspectRatio="none">
        <defs><linearGradient id="area-fill" x2="0" y2="1"><stop stop-color="#428aff" stop-opacity=".22"/><stop offset="1" stop-color="#428aff" stop-opacity=".02"/></linearGradient></defs>
        ${grid.join('')}
        <polygon points="${step/2},180 ${points} ${900-step/2},180" fill="url(#area-fill)"/>
        ${bars}<polyline points="${points}" stroke="#2563ff" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="plot-targets">${targets}</div>
    </div></div>`;
}

export function createInsights({ api, escapeHTML, notify }) {
  const $ = selector => document.querySelector(selector);
  let refreshingMessages = false, refreshingStats = false;
  let nextStatsRefresh = false;
  let lastTrend, lastMessages;
  const count = value => Number.isFinite(value) ? value : 0;
  const formatDuration = seconds => {
    if (seconds == null) return '—';
    return seconds >= 3600 ? (seconds / 3600).toFixed(1) + ' 小时' :
      seconds >= 60 ? (seconds / 60).toFixed(1) + ' 分钟' : Math.round(seconds) + ' 秒';
  };
  const timestamp = value => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false }) : '';
  };

  async function unread() {
    const badge = $('#notification-count');
    try {
      const value = count((await api('/api/notifications/unread')).count);
      badge.textContent = value > 99 ? '99+' : String(value);
      badge.hidden = !value;
      $('#notification-bell').setAttribute('aria-label', '消息中心，' + value + ' 条未读');
    } catch {
      badge.hidden = true;
      $('#notification-bell').setAttribute('aria-label', '消息中心，未读状态暂不可用');
    }
  }

  async function messages() {
    if (refreshingMessages) return;
    refreshingMessages = true;
    const list = $('#message-list');
    try {
      const rows = await api('/api/notifications');
      if (!Array.isArray(rows)) throw new Error('消息列表格式错误');
      const pending = rows.filter(row => !row.read).length;
      $('#message-unread').textContent = pending + ' 条未读';
      $('#message-read-all').disabled = pending === 0;
      const current = JSON.stringify(rows);
      if (lastMessages === current) { await unread(); return; }
      lastMessages = current;
      list.innerHTML = rows.length ? rows.map(row => {
        const id = escapeHTML(row.id);
        const date = escapeHTML(timestamp(row.createdAt));
        return '<article class="message-row ' + (row.read ? '' : 'message-unread') + '"><span class="message-indicator" aria-label="' +
          (row.read ? '已读' : '未读') + '"></span><div class="message-copy"><h3>' + escapeHTML(row.title) +
          '</h3><p>' + escapeHTML(row.message) + '</p><small>' + date + '</small></div>' +
          (row.read ? '<span class="message-state">已读</span>' :
            '<button type="button" class="secondary" data-read-message="' + id + '">标为已读</button>') + '</article>';
      }).join('') : '<div class="empty-state"><h3>暂无消息</h3><p>课程创建或任务处理完成后，相关消息会在这里显示。</p></div>';
      await unread();
    } catch (error) {
      lastMessages = null;
      list.textContent = error.message;
      $('#message-read-all').disabled = true;
    } finally { refreshingMessages = false; }
  }

  async function markRead(path, button) {
    button.disabled = true;
    try {
      await api(path, { method: 'PATCH' });
      await messages();
    } catch (error) {
      notify(error.message, true);
      button.disabled = false;
    }
  }

  async function statistics() {
    if (refreshingStats) { nextStatsRefresh = true; return; }
    refreshingStats = true;
    const chart = $('#statistics-trend');
    const days = $('#statistics-days').value;
    try {
      const data = await api('/api/statistics?days=' + days);
      if (days !== $('#statistics-days').value) return;
      const trend = data.trend;
      if (!Array.isArray(trend)) throw new Error('趋势数据格式错误');
      $('#stat-new-courses').textContent = count(data.coursesCreated);
      $('#stat-total-tasks').textContent = count(data.totalTasks);
      $('#stat-finished-tasks').textContent = count(data.succeededTasks);
      $('#stat-failed-tasks').textContent = count(data.failedTasks);
      $('#stat-video-time').textContent = formatDuration(data.totalVideoSeconds);
      $('#stat-processing-time').textContent = formatDuration(data.averageProcessingMs == null ? null : data.averageProcessingMs / 1000);
      const maximum = Math.max(1, ...trend.flatMap(row => [count(row.coursesCreated), count(row.succeededTasks), count(row.failedTasks)]));
      const bar = (value, cls) => '<div class="trend-value"><progress class="' + cls + '" max="' + maximum + '" value="' +
        count(value) + '" aria-label="' + count(value) + '"></progress><span>' + count(value) + '</span></div>';
      const current = days + JSON.stringify(trend);
      if (lastTrend === current) return;
      chart.innerHTML = trend.length ? activityPlot(trend, count, escapeHTML) + '<div class="table-wrap"><table class="trend-table"><thead><tr><th>日期 (UTC)</th><th>新增课程</th><th>任务数</th><th>完成任务</th><th>失败任务</th><th>视频时长</th></tr></thead><tbody>' +
        trend.map(row => '<tr><td>' + escapeHTML(row.date) + '</td><td>' + bar(row.coursesCreated, 'trend-courses') +
          '</td><td>' + count(row.totalTasks) + '</td><td>' + bar(row.succeededTasks, 'trend-success') +
          '</td><td>' + bar(row.failedTasks, 'trend-failed') + '</td><td>' + escapeHTML(formatDuration(row.totalVideoSeconds)) + '</td></tr>').join('') +
        '</tbody></table></div>' : '<div class="empty-state"><h3>暂无统计记录</h3><p>创建课程并完成处理任务后会出现历史趋势。</p></div>';
      chart.querySelectorAll('.axis').forEach(axis => axis.style.bottom = Number(axis.dataset.level)*100+'%');
      lastTrend = current;
    } catch (error) {
      lastTrend = null;
      chart.textContent = error.message;
    } finally {
      refreshingStats = false;
      if (nextStatsRefresh) { nextStatsRefresh = false; statistics(); }
    }
  }

  $('#notification-bell').addEventListener('click', () => { location.hash = '/notifications'; messages(); });
  $('#message-refresh').addEventListener('click', messages);
  $('#message-read-all').addEventListener('click', event => markRead('/api/notifications/read-all', event.currentTarget));
  $('#message-list').addEventListener('click', event => {
    const button = event.target.closest('[data-read-message]');
    if (button) markRead('/api/notifications/' + encodeURIComponent(button.dataset.readMessage) + '/read', button);
  });
  $('#statistics-days').addEventListener('change', statistics);
  $('#statistics-refresh').addEventListener('click', statistics);
  return { unread, messages, statistics };
}
