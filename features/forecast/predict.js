const Arima = require('arima');

module.exports = function predict({ data, monthsToPredict = 5 } = {}, reportError = error => console.error('Prediction failed:', error)) {

  if (!Array.isArray(data) || !data.every(Number.isFinite)) {
    return { status: 400, body: { error: 'Data must be an array of numbers.' } };
  }

  if (!Number.isSafeInteger(monthsToPredict) || monthsToPredict < 1) {
    return { status: 400, body: { error: 'The forecast length must be a positive integer.' } };
  }

  try {
    const model = new Arima({ p: 1, d: 1, q: 1 });
    model.train(data);
    return { status: 200, body: { forecast: model.predict(monthsToPredict) } };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Series too short')) {
      return { status: 422, body: { error: error.message } };
    }

    reportError(error);
    return { status: 500, body: { error: 'The prediction model could not calculate a forecast.' } };
  }
};
