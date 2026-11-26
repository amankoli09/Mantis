export const config = { api: { bodyParser: false } };

const handlers = {
  GET(req, res) { return res.status(200).end(); },
  POST(req, res) { return res.status(201).end(); },
};

export default function handler(req, res) { return handlers[req.method](req, res); }
