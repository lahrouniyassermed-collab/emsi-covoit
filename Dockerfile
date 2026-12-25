FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt uvicorn==0.34.0
COPY app ./app
COPY public ./public
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8010"]
