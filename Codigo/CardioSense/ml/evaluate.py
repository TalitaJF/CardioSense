from pathlib import Path
import json
import numpy as np
from dtw_model import DtwKnnModel


ROOT = Path(__file__).resolve().parent
data = np.load(ROOT / "data" / "mitbih_binary_250hz.npz")
model = DtwKnnModel(ROOT / "model" / "knn_dtw_prototypes.npz")

predictions = []
for index, signal in enumerate(data["x_test"]):
    result = model.predict(signal, int(data["fs_hz"]))
    predictions.append(result["class_id"])
    print(f"{index + 1}/{len(data['y_test'])}: {result['label']}")

y_true = data["y_test"].astype(int)
y_pred = np.asarray(predictions)
matrix = np.zeros((2, 2), dtype=int)
for actual, predicted in zip(y_true, y_pred):
    matrix[actual, predicted] += 1

metrics = {
    "accuracy": float(np.mean(y_true == y_pred)),
    "confusion_matrix": matrix.tolist(),
    "test_examples": int(len(y_true)),
}
(ROOT / "model" / "evaluation.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
print(json.dumps(metrics, indent=2))
