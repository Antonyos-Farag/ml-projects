# ML Projects

Four small machine learning projects that predict a **surge multiplier** (how much a price goes up) from demand, supply, weather and day of week.

## Projects

### ML_Project
A notebook that prepares the pricing data (demand, supply, weather, weekend flag) and trains an **SVR** (Support Vector Regression) model with an RBF kernel. It scores the model with MSE, RMSE, MAE and R², compares it against a simple mean baseline, and saves the trained model.

### ML_Project_Decision_Tree_saved
The same data preparation, but with a **Decision Tree Regressor**. It uses the same metrics, shows which features matter most, plots the tree, and saves the trained model.

### Linear Regression Model
A single Python script that follows the same steps with a **Linear Regression** model.

### ML_gui
A small web app ("Surge price estimator") built with Flask. It loads the saved models (Linear Regression, SVR and Decision Tree), lets you enter values and returns a surge estimate. A "View code" button shows the code behind each model.

## Notes
- The dataset `pricing_dataset.csv` is not included. The notebooks and training scripts expect it in the same folder. The GUI does not need it.
