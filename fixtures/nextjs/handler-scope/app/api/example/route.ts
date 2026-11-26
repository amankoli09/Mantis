export async function GET() {
  return new Response('ok');
}

export async function POST(request: Request) {
  await getServerSession();
  await request.json();
  await database.create();
  return new Response('created');
}
