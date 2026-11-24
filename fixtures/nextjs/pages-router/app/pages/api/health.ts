export default function handler(req: any, res: any) {
  if (req.method === 'POST') return res.status(201).json(req.body);
  if (req.method === 'GET') return res.status(200).json(req.query);
  return res.status(405).end();
}
