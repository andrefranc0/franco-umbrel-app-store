FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV DATA_DIR=/data PORT=8080 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8080
# 1 worker com várias threads: o estado do processamento fica na memória; timeout 0 para uploads grandes
CMD ["gunicorn","-b","0.0.0.0:8080","-w","1","--threads","8","--timeout","0","app:app"]
