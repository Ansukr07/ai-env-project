FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY scripts ./scripts
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh
ENV PORT=8002
ENV DATA_DIR=/data
EXPOSE 8002
ENTRYPOINT ["./docker-entrypoint.sh"]
