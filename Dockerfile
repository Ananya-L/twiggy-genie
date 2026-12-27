# For running outside Vercel. Needs DATABASE_URL, ANTHROPIC_API_KEY and APP_URL at run time.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
