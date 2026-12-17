FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
COPY analysis/incident_detector.py analysis/incident_detector.py
COPY analysis/statistical_detection.py analysis/statistical_detection.py
COPY agent/diagnose.py agent/diagnose.py
COPY agent/evidence_graph.py agent/evidence_graph.py
COPY agent/probes.py agent/probes.py
COPY agent/investigation.py agent/investigation.py
COPY evaluation/ablation.py evaluation/ablation.py
COPY observability/telemetry.py observability/telemetry.py
COPY dashboard/index.html dashboard/index.html
COPY frontend/dist frontend/dist

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
