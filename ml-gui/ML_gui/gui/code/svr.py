import os
import time
import joblib
import numpy as np
import pandas as pd

from itertools import product
from sklearn.svm import SVR
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score

FAST_MODE = False


#----------------------- The Data & Preprocessing -------------------------------------

df = pd.read_csv("pricing_dataset.csv")

df["timestamp"] = pd.to_datetime(df["hour"], errors="coerce")

df = df[df["timestamp"] >= "2023-01-01"].copy()

df["temp_c"] = df["temp"] - 273.15

df["demand_supply_ratio"] = df["demand"] / df["supply"]

df["log_demand"] = np.log1p(df["demand"])
df["log_supply"] = np.log1p(df["supply"])
# 3amalet dee ba3daha 34an hatkon worst 3alatol

df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)

df = df.drop(
    columns=["hour", "temp", "is_rainy", "weather_main"],
    errors="ignore"
)


#----------------------- Train Test Split & Select X, Y -------------------------------------

hours = np.sort(df["timestamp"].unique())
cut   = hours[int(len(hours) * 0.8)]
train = df[df["timestamp"] <  cut]
test  = df[df["timestamp"] >= cut]

features = ["demand_supply_ratio", "rain", "temp_c","log_demand", "log_supply","is_weekend"]
target = "surge_multiplier_noisy"

X_train, y_train = train[features], train[target]
X_test,  y_test  = test[features],  test[target]


#----------------------- Checks -------------------------------------

assert df["timestamp"].notna().all(), "Some timestamps failed to parse"# the notna() method returns a boolean Series indicating whether each value is not NA (i.e., not missing). The all() method checks if all values in the Series are True. If any timestamp failed to parse and is NaN, this assertion will raise an error with the message "Some timestamps failed to parse".
assert (df["supply"] > 0).all(), "supply must be > 0 (ratio divides by it)"
assert train["timestamp"].max() < test["timestamp"].min(), "train and test overlap in time"# The latest time on the training set must be before the earliest time on the test set. Otherwise, the model is trained on data from the future (leakage).
assert not X_train.isna().any().any() and not X_test.isna().any().any(), "NaNs in features"

print("Train:", X_train.shape, " Test:", X_test.shape)
print("Train period:", train["timestamp"].min(), "->", train["timestamp"].max())
print("Test  period:", test["timestamp"].min(),  "->", test["timestamp"].max())


#----------------------- Metric Functions -------------------------------------

def get_metrics(y_true, y_pred):
    """Return the four regression metrics as a dictionary."""
    mse = mean_squared_error(y_true, y_pred)
    return {
        "MSE":  mse,
        "RMSE": np.sqrt(mse),
        "MAE":  mean_absolute_error(y_true, y_pred),
        "R2":   r2_score(y_true, y_pred),
    }
def predict_surge(model, X):
    return np.clip(model.predict(X), 1.0, None) 
    # np.clip() limits values within a range. 
    # Any prediction of 1.0 or above stays the same -> “Predict normally, but never return a value lower than 1.0.”

scores = {}


#----------------------- Baselines -------------------------------------

mean_train_pred = np.full(len(y_train), y_train.mean())
mean_test_pred  = np.full(len(y_test),  y_train.mean())
scores["Mean baseline | train"] = get_metrics(y_train, mean_train_pred)
scores["Mean baseline | test"]  = get_metrics(y_test,  mean_test_pred)

lin = Pipeline([("scaler", StandardScaler()),
                ("lin", LinearRegression())])
lin.fit(X_train, y_train)
scores["LinReg | train"] = get_metrics(y_train, predict_surge(lin, X_train))
scores["LinReg | test"]  = get_metrics(y_test,  predict_surge(lin, X_test))

print(pd.DataFrame(scores).T.round(4))


#----------------------- The Model: SVR -------------------------------------

svr = Pipeline([
    ("scaler", StandardScaler()),
    ("svr", SVR(kernel="rbf", C=1, epsilon=0.02, gamma="scale", cache_size=1000)),
])

if FAST_MODE:
    fit_rows = train.sample(8000, random_state=0)
    X_fit, y_fit = fit_rows[features], fit_rows[target]
else:
    X_fit, y_fit = X_train, y_train

t0 = time.time()
svr.fit(X_fit, y_fit)
print(f"SVR trained on {len(X_fit):,} rows in {time.time() - t0:.1f} seconds")


#----------------------- Model Evaluation -------------------------------------

scores["SVR | train"] = get_metrics(y_train, predict_surge(svr, X_train))
scores["SVR | test"]  = get_metrics(y_test,  predict_surge(svr, X_test))

results = pd.DataFrame(scores).T
print(results.round(4))

ratio = scores["SVR | test"]["MSE"] / scores["Mean baseline | test"]["MSE"]
print(f"\nSVR test MSE is {ratio:.1%} of the baseline's test MSE")
print(f"Gap between train and test R2: "
      f"{scores['SVR | train']['R2'] - scores['SVR | test']['R2']:+.4f}")

def regression_accuracy(y_true, y_pred, tolerance=0.05):
    y_true = np.asarray(y_true)
    y_pred = np.asarray(y_pred)

    percentage_error = np.abs((y_true - y_pred) / y_true)
    return (percentage_error <= tolerance).mean()
    
train_accuracy = regression_accuracy(y_train, predict_surge(svr, X_train))
test_accuracy = regression_accuracy(y_test, predict_surge(svr, X_test))

print(f"SVR train accuracy within 5%: {train_accuracy:.2%}")
print(f"SVR test accuracy within 5%:  {test_accuracy:.2%}")


#----------------------- Tuning C and epsilon -------------------------------------

train_hours = np.sort(train["timestamp"].unique())
val_cut = train_hours[int(len(train_hours) * 0.8)]

fit_part = train[train["timestamp"] < val_cut].sample(8000, random_state=0)
val_part = train[train["timestamp"] >= val_cut]

tuning = []
for C, eps in product([0.5, 1, 5], [0.01, 0.02, 0.05]):
    m = Pipeline([("scaler", StandardScaler()),
                  ("svr", SVR(kernel="rbf", C=C, epsilon=eps, gamma="scale"))])
    m.fit(fit_part[features], fit_part[target])
    s = get_metrics(val_part[target], predict_surge(m, val_part[features]))
    tuning.append({"C": C, "epsilon": eps, **s})

tuning_df = pd.DataFrame(tuning).sort_values("R2", ascending=False)
print(tuning_df.round(4).to_string(index=False))


#----------------------- Save the Model -------------------------------------

import os
import joblib

model_folder = "trained_models"
os.makedirs(model_folder, exist_ok=True)

model_path = os.path.join(model_folder, "svr_demand_surge_model.joblib")

joblib.dump(svr, model_path)

print(f"Model saved to: {model_path}")
