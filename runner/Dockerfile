FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /opt/codecheck
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY dist/server/runner ./runner
COPY dist/server/server/validation.js ./server/validation.js
COPY dist/server/shared ./shared
USER pwuser
ENV HOME=/tmp
ENTRYPOINT ["node", "/opt/codecheck/runner/worker.js"]
