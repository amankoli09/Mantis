export const config = { api: { bodyParser: false } };
export default function handler(req: any, res: any) {
  switch (req.method) { case 'DELETE': return res.end(); case 'PATCH': return res.end(); }
}
