FROM node:22-bookworm-slim

# Install Python and virtual-environment support
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 python3-venv && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create and activate the Python virtual environment
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Runtime environment settings
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV NODE_ENV=production

# Upgrade pip tooling before installing ML dependencies
RUN pip install --no-cache-dir --upgrade pip setuptools wheel

# Install CPU-only PyTorch.
# PyPI remains the primary index; PyTorch's index is an additional source.
RUN pip install --no-cache-dir \
    --extra-index-url https://download.pytorch.org/whl/cpu \
    torch

# Install Hugging Face Transformers
RUN pip install --no-cache-dir transformers

# Copy application files
COPY server.js chat.py index.html chat.html ./

# Copy the trained model
COPY tomlabs-shakespeare ./tomlabs-shakespeare

# Start the Node.js server
CMD ["node", "server.js"]
