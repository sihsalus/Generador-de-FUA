FROM node:24-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0 AS build

WORKDIR /FUA_Generator
# Chromium is installed by the runtime image.
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build -- --sourceMap false \
    && npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
    && find dist -name '*.test.js' -delete

# Use the same Alpine base as the Node build. Only copy the runtime executable.
FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
WORKDIR /FUA_Generator
RUN apk upgrade --no-cache \
    && apk add --no-cache ca-certificates chromium font-liberation libstdc++ tini tzdata \
    && addgroup -S -g 1000 node \
    && adduser -S -D -u 1000 -G node node \
    && mkdir logs && chown node:node logs

ENV NODE_ENV=production \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /FUA_Generator/node_modules ./node_modules
COPY --from=build /FUA_Generator/dist ./src
COPY package.json ./
# Keep paths shared by the renderer, static routes and preview templates.
COPY src/public ./src/public
COPY src/utils/FUA_Schema_Examples ./src/utils/FUA_Schema_Examples
COPY src/utils/VisitExamples ./src/utils/VisitExamples
COPY src/utils/FUA_FrameMapping_Examples ./src/utils/FUA_FrameMapping_Examples

USER node
EXPOSE 3000
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/index.js"]
