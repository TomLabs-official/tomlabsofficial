
FROM node:22-bookworm-slim

# Install Python
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node.js production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application files
COPY server.js index.html chat.html chat.py ./

# Configure production environment
ENV NODE_ENV=production
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1

# Start the Node.js server
CMD ["node", "server.js"]
