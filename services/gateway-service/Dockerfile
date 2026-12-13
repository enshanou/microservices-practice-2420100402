FROM node:22-bookworm-slim
WORKDIR /app
COPY server.mjs course-discovery.mjs ./
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
