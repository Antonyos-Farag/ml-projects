import os

# Must come before numpy/sklearn are imported. Avoids the Windows
# "OpenBLAS error: Memory allocation still failed" crash.
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"

import threading
import webbrowser
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).parent
CODE_DIR = BASE_DIR / "code"  # the .py files shown by the "View code" button


# ---------------------------------------------------------------------------
# Models. To add another one later (Logistic, Tree, ...), load it here and
# add one entry to MODELS. The page and /predict pick it up automatically.
# ---------------------------------------------------------------------------
MODELS = {}

# Linear regression: saved as {"model": ..., "features": [...]}
linear_bundle = joblib.load(BASE_DIR / "linear_regression_model.pkl")
MODELS["linear"] = {
    "label": "Linear regression",
    "code_file": "linear_regression.py",
    "model": linear_bundle["model"],
    "features": list(linear_bundle["features"]),
}

# SVR: saved as a Pipeline(StandardScaler -> SVR), so scaling happens inside it
svr_path = BASE_DIR / "svr_demand_surge_model.joblib"
if svr_path.exists():
    svr_pipeline = joblib.load(svr_path)
    MODELS["svr"] = {
        "label": "SVR",
        "code_file": "svr.py",
        "model": svr_pipeline,
        "features": list(svr_pipeline.feature_names_in_),
    }

# Decision Tree: saved with joblib.dump(model). It was fitted on a DataFrame,
# so it remembers its feature names (same trick as the SVR above).
tree_path = BASE_DIR / "decision_tree_surge_model.joblib"
if tree_path.exists():
    tree_model = joblib.load(tree_path)
    MODELS["tree"] = {
        "label": "Decision Tree",
        "code_file": "decision_tree.py",
        "model": tree_model,
        "features": list(tree_model.feature_names_in_),
    }

app = Flask(__name__)


def build_features(demand, supply, temp_c, rain, day_of_week):
    """Repeat the exact preprocessing used in training."""
    return pd.DataFrame(
        [
            {
                "demand_supply_ratio": demand / supply,
                "rain": rain,
                "temp_c": temp_c,
                "log_demand": np.log1p(demand),
                "log_supply": np.log1p(supply),
                "is_weekend": int(day_of_week >= 5),
            }
        ]
    )


@app.route("/")
def index():
    models = [{"key": k, "label": m["label"]} for k, m in MODELS.items()]
    return render_template("index.html", models=models)


@app.route("/code/<key>")
def model_code(key):
    """Send the source code of one model (read from the code/ folder)."""
    model = MODELS.get(key)
    if model is None:
        return jsonify(error="Unknown model."), 404
    path = CODE_DIR / model["code_file"]
    if not path.is_file():
        return jsonify(error=f"Put the code in code/{model['code_file']} to show it here."), 404
    return jsonify(
        label=model["label"],
        filename=model["code_file"],
        code=path.read_text(encoding="utf-8"),
    )


@app.route("/predict", methods=["POST"])
def predict():
    data = request.get_json(silent=True) or {}
    try:
        demand = float(data["demand"])
        supply = float(data["supply"])
        temp_c = float(data["temp_c"])
        rain = int(data["rain"])
        day_of_week = int(data["day_of_week"])
    except (KeyError, TypeError, ValueError):
        return jsonify(error="Fill in every field with a number."), 400

    if demand < 0:
        return jsonify(error="Demand can't be negative."), 400
    if supply <= 0:
        return jsonify(error="Supply must be greater than 0."), 400
    if rain not in (0, 1):
        return jsonify(error="Rain must be 0 or 1."), 400
    if day_of_week not in range(7):
        return jsonify(error="Pick a day of the week."), 400

    row = build_features(demand, supply, temp_c, rain, day_of_week)

    predictions = {}
    for key, m in MODELS.items():
        raw = float(m["model"].predict(row[m["features"]])[0])
        predictions[key] = {
            "label": m["label"],
            "multiplier": round(max(raw, 1.0), 3),  # surge never goes below 1.0
            "raw": round(raw, 3),
        }

    ratio = demand / supply

    # Ranges seen in pricing_dataset.csv. Models extrapolate badly outside them.
    warning = None
    if ratio > 1.86 or ratio < 0.2 or supply < 5:
        warning = (
            "These numbers are outside what the models were trained on "
            "(demand/supply between 0.2 and 1.86, at least 5 drivers). "
            "Treat these estimates with caution."
        )

    return jsonify(predictions=predictions, ratio=round(ratio, 2), warning=warning)


if __name__ == "__main__":
    threading.Timer(1, lambda: webbrowser.open("http://127.0.0.1:5000")).start()
    app.run(debug=True, use_reloader=False)
