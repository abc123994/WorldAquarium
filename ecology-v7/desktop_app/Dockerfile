FROM node:24-slim
WORKDIR /app
COPY r2-engine /app/r2-engine
COPY ecology-plan-v3 /app/ecology-plan-v3
COPY motion.mjs river.clearance r2-authority.mjs /app/
RUN mkdir -p /data
VOLUME /data
ENV NODE_ENV=production
EXPOSE 8878
CMD ["node","r2-authority.mjs"]
