FROM python:3.13-slim

# POSIX signs are reversed. Beijing is UTC+8 all year, even without tzdata.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONUTF8=1 \
    LANG=C.UTF-8 \
    WORLD_BIND=0.0.0.0 \
    WORLD_DATA=/data \
    TZ=CST-8

RUN mkdir -p /data && chown 10001:10001 /data
WORKDIR /app
COPY server/ ./server/
COPY web/ ./web/
USER 10001:10001
EXPOSE 8765
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD ["python", "server/healthcheck.py"]
CMD ["python", "server/service.py"]
