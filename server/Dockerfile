# The API. Node runs the TypeScript files directly, so nothing is compiled.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY grammars ./grammars
COPY data ./data
USER node
EXPOSE 8810
# The options are those of "npm start": without them a large submission needs gigabytes of memory.
CMD ["node", "--liftoff-only", "--max-semi-space-size=8", "src/index.ts"]
