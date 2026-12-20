FROM node:22-bookworm-slim
WORKDIR /app
COPY *.mjs package.json ./
COPY public ./public
USER node
EXPOSE 18090
CMD ["node", "server.mjs"]
