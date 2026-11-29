
FROM node:22-bookworm-slim

# Install Python and virtual environment support
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        python3 \
        python3-venv && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create Python environment
RUN python3 -m venv /opt/venv

ENV PATH="/opt/venv/bin:$PATH"
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV NODE_ENV=production

# Install CPU-only PyTorch
RUN pip install --no-cache-dir \
    --index-url https://download.pytorch.org/whl/cpu \
    torch

# Install Hugging Face Transformers
RUN pip install --no-cache-dir transformers

# Copy Node.js and Python application files
COPY server.js chat.py index.html chat.html ./

# Copy your trained ShakespeareGPT model
COPY tomlabs-shakespeare ./tomlabs-shakespeare

# Start the Node.js server
CMD ["node", "server.js"]
