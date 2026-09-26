FROM node:22-bookworm-slim

# Debian 크롬(chromium)을 쓴다. puppeteer가 받는 Chrome for Testing은 linux/arm64 빌드가 없다.
# 폰트: Pretendard는 CDN에서 받고, 받지 못할 때를 대비해 한글 폰트(Noto CJK)를 깔아둔다.
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium fonts-noto-cjk fonts-noto-color-emoji dumb-init \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

USER node

EXPOSE 3005

# 크롬 자식 프로세스가 좀비로 남지 않게 dumb-init으로 신호를 넘긴다.
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "src/index.js"]
