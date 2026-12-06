import numpy as np
import pandas as pd
import joblib
from sklearn.tree import DecisionTreeRegressor
from sklearn.metrics import r2_score, mean_absolute_error, mean_squared_error

# ---------- Load and clean the data ----------
df = pd.read_csv("pricing_dataset.csv")
df["timestamp"] = pd.to_datetime(df["hour"], errors="coerce")
df = df[df["timestamp"] >= "2023-01-01"].copy()

# ---------- Feature engineering ----------
df["temp_c"] = df["temp"] - 273.15
df["demand_supply_ratio"] = df["demand"] / df["supply"]
df["log_demand"] = np.log1p(df["demand"])
df["log_supply"] = np.log1p(df["supply"])
df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)

# ---------- Split by time (80% train, 20% test) ----------
hours = np.sort(df["timestamp"].unique())
cut = hours[int(len(hours) * 0.8)]
train = df[df["timestamp"] < cut]
test = df[df["timestamp"] >= cut]

features = ["demand_supply_ratio", "rain", "temp_c",
            "log_demand", "log_supply", "is_weekend"]
target = "surge_multiplier_noisy"

X_train, y_train = train[features], train[target]
X_test, y_test = test[features], test[target]

# ---------- Train the Decision Tree ----------
decision_tree_model = DecisionTreeRegressor(
    max_depth=8,
    min_samples_leaf=20,
    random_state=42,
)
decision_tree_model.fit(X_train, y_train)

# ---------- Evaluate ----------
y_pred = decision_tree_model.predict(X_test)
print("R2  :", r2_score(y_test, y_pred))
print("MAE :", mean_absolute_error(y_test, y_pred))
print("RMSE:", np.sqrt(mean_squared_error(y_test, y_pred)))

# ---------- Save ----------
joblib.dump(decision_tree_model, "decision_tree_surge_model.joblib")
