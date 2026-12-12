FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir "numpy>=2.0,<3" "scipy>=1.14,<2" "numba>=0.61,<1"
COPY classifier_service.py dtw_model.py ./
ENV CLASSIFIER_HOST=0.0.0.0 CLASSIFIER_PORT=8000 CARDIOSENSE_MODEL=/model/knn_dtw_prototypes.npz NUMBA_CACHE_DIR=/tmp/numba-cache
USER 65534:65534
CMD ["python", "classifier_service.py"]
