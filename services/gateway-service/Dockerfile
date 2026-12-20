FROM node:22-bookworm-slim
WORKDIR /app
COPY server.mjs course-discovery.mjs final-access.mjs metrics.mjs ./
USER node
EXPOSE 8080 9090
CMD ["node", "server.mjs"]
