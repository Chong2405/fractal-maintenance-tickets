FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY frontend/package*.json ./frontend/
COPY backend/package*.json ./backend/
RUN npm ci --prefix frontend && npm ci --prefix backend
COPY frontend/ ./frontend/
COPY backend/ ./backend/
RUN npm run build --prefix frontend && npm run build --prefix backend && npm prune --omit=dev --prefix backend

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/frontend/dist ./frontend/dist
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/package.json ./backend/package.json
COPY --from=build /app/backend/node_modules ./backend/node_modules
USER node
CMD ["node", "backend/dist/server.js"]
