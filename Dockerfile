# Pinned: "node:lts" moves on its own and stopped building when it changed Debian version.
FROM node:24.24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

# We use the Chromium package installed below, not a browser downloaded by npm
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH="/usr/bin/chromium"

# Install necessary dependencies for Puppeteer and Chromium
RUN apt update && apt install -y --no-install-recommends \
  fonts-liberation \
  libasound2 \
  libatk-bridge2.0-0 \
  libatk1.0-0 \
  libcups2 \
  libdrm2 \
  libgbm1 \
  libgtk-3-0 \
  libnspr4 \
  libnss3 \
  libx11-xcb1 \
  libxcomposite1 \
  libxdamage1 \
  libxrandr2 \
  xdg-utils \
  libu2f-udev \
  libxshmfence1 \
  libglu1-mesa \
  chromium \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /FUA_Generator
# Install exactly the reviewed versions; "npm install" without the lockfile
# would bring whatever was published that day.
COPY package.json package-lock.json /FUA_Generator/
RUN npm ci
COPY . /FUA_Generator
EXPOSE 3000
CMD ["npm", "start"]
