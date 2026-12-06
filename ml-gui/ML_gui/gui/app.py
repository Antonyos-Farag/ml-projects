import os

# Must come before numpy/sklearn are imported. Avoids the Windows
# "OpenBLAS error: Memory allocation still failed" crash.
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"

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


@app.route("/curve")
def model_curve():
    """Return predictions from the bundled models across a demand/supply sweep."""
    try:
        supply = float(request.args.get("supply", 50))
        temp_c = float(request.args.get("temp_c", 22))
        rain = int(request.args.get("rain", 0))
        weekend = int(request.args.get("weekend", 0))
    except (TypeError, ValueError):
        return jsonify(error="Curve inputs must be numeric."), 400

    if not np.isfinite(supply) or supply <= 0:
        return jsonify(error="Supply must be a finite number greater than 0."), 400
    if not np.isfinite(temp_c):
        return jsonify(error="Temperature must be a finite number."), 400
    if rain not in (0, 1) or weekend not in (0, 1):
        return jsonify(error="Rain and weekend must each be 0 or 1."), 400

    ratios = np.linspace(0.2, 1.86, 40)
    day_of_week = 5 if weekend else 2
    rows = [build_features(float(ratio * supply), supply, temp_c, rain, day_of_week) for ratio in ratios]
    features_frame = pd.concat(rows, ignore_index=True)

    curves = []
    for key, model_info in MODELS.items():
        raw = np.asarray(
            model_info["model"].predict(features_frame[model_info["features"]]),
            dtype=float,
        )
        values = [
            {"ratio": round(float(ratio), 3), "multiplier": round(max(float(prediction), 1.0), 4)}
            for ratio, prediction in zip(ratios, raw)
        ]
        curves.append({"key": key, "label": model_info["label"], "values": values})

    importance = []
    tree_info = MODELS.get("tree")
    if tree_info is not None and hasattr(tree_info["model"], "feature_importances_"):
        importance = [
            {"feature": str(name), "value": float(value)}
            for name, value in zip(
                tree_info["features"],
                tree_info["model"].feature_importances_,
            )
        ]
        importance.sort(key=lambda item: item["value"], reverse=True)

    return jsonify(
        curves=curves,
        importance=importance,
        context={
            "supply": supply,
            "temp_c": temp_c,
            "rain": rain,
            "weekend": weekend,
            "ratio_min": 0.2,
            "ratio_max": 1.86,
        },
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

    if not np.isfinite([demand, supply, temp_c]).all():
        return jsonify(error="Demand, supply and temperature must be finite numbers."), 400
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
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "5000")),
        debug=False,
        use_reloader=False,
    )
