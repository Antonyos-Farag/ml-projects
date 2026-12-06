import numpy as np
import pandas as pd
import joblib

from sklearn.linear_model import LinearRegression

from sklearn.metrics import (
mean_squared_error,
r2_score,
)

#-----------------------The Data & Preprocessing-------------------------------------
df = pd.read_csv("pricing_dataset.csv")

df["timestamp"] = pd.to_datetime(df["hour"], errors="coerce")

df = df[df["timestamp"] >= "2023-01-01"].copy()

df["temp_c"] = df["temp"] - 273.15

df["demand_supply_ratio"] = df["demand"] / df["supply"]

df["log_demand"] = np.log1p(df["demand"])
df["log_supply"] = np.log1p(df["supply"])

df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)

df = df.drop(
    columns=["hour", "temp", "is_rainy", "weather_main"],
    errors="ignore"
)


#-----------------------Select X, Y-------------------------------------
features = [
    "demand_supply_ratio",
    "rain",
    "temp_c",
    "log_demand",
    "log_supply",
    "is_weekend"
]

target = "surge_multiplier_noisy"


#-----------------------Train Test Split-------------------------------------
hours = np.sort(df["timestamp"].unique())

cut = hours[int(len(hours) * 0.8)]

train = df[df["timestamp"] < cut]
test = df[df["timestamp"] >= cut]

X_train = train[features]
y_train = train[target]

X_test = test[features]
y_test = test[target]


#-----------------------Train the Model-------------------------------------
model = LinearRegression()
model.fit(X_train, y_train)



#-----------------------Save the Model-------------------------------------

joblib.dump(
    {
        "model": model,
        "features": features
    },
    "linear_regression_model.pkl"
)

print("Model Saved Successfully!")


#-----------------------Predict the Model-------------------------------------
Y_predict = model.predict(X_test)
print("\n-----------------------Predict the Model-------------------------------------")
print("Prediction: ", Y_predict)
print("Actual Value: ",y_test.values)


#-----------------------Model Evaluation-------------------------------------
print("\n-----------------------Model Evaluation-------------------------------------")
mse = mean_squared_error(y_test, Y_predict)
rmse = np.sqrt(mse)
r2 = r2_score(y_test, Y_predict)

print("MSE: ", mse)
print("RMSE: ", rmse)
print("R2: ", r2)

train_r2 = model.score(X_train, y_train) * 100
test_r2 = model.score(X_test, y_test) * 100

print(f"Training Score: {train_r2:.2f}%")
print(f"Testing Score: {test_r2:.2f}%")


#-----------------------The Weight & Bais-------------------------------------
print("\n-----------------------The Weight & Bais-------------------------------------")
print("The Bais: ",model.intercept_)
print("Coefficients: ")
for feature,weight in zip(features,model.coef_):
    print(feature, weight)


#-----------------------Predict New Value-------------------------------------
new_data = pd.DataFrame({
    "demand_supply_ratio": [1.0],
    "rain": [1],
    "temp_c": [12.958598200758956],
    "log_demand": [2.0794415416798357],
    "log_supply": [2.0794415416798357],
    "is_weekend": [0]
})

prediction = model.predict(new_data)

print("Prediction:", prediction[0])