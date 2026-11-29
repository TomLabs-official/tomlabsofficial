FROM node:22-bookworm-slim

# Install Python and virtual-environment support
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 python3-venv && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create the Python virtual environment
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Runtime environment settings
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    NODE_ENV=production

# Upgrade pip tooling
RUN pip install --no-cache-dir --upgrade pip setuptools wheel

# Install CPU-only PyTorch
RUN pip install --no-cache-dir \
    --extra-index-url https://download.pytorch.org/whl/cpu \
    torch

# Install Hugging Face Transformers
RUN pip install --no-cache-dir transformers

# Copy the server, Python chat script, and merged homepage
COPY server.js chat.py index.html ./

# Copy the trained model
COPY tomlabs-shakespeare ./tomlabs-shakespeare

# Start the Node.js server
CMD ["node", "server.js"]
