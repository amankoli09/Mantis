export async function GET(request: Request) {
  return Response.json(await request.json());
}

export const POST = withAuth(async () => new Response());
