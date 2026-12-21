
/** Dev NodeJS model that hosts Machine learning model.
 * Run this script with Node.js to start the server:
 * `node server.js`
 */

const express = require('express');
const predict = require('./features/forecast/predict');
const cors = require('cors');
const server = express();
const port = 3223;

server.use(cors()); // Add this line before your routes
// Middleware to parse JSON body data
server.use(express.json());

server.post('/predict', (req, res) => {
  const { status, body } = predict(req.body);
  res.status(status).json(body);
});

// Start the server
server.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});
