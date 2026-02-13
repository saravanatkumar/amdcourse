FROM mcr.microsoft.com/playwright:v1.49.1-noble

WORKDIR /app

COPY package.json ./
RUN npm install --production

COPY . .

# Create required directories
RUN mkdir -p logs screenshots certificates recordings

CMD ["node", "src/index.js"]
