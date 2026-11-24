const prisma = { user: { delete: async () => undefined } };
export async function DELETE() { await prisma.user.delete(); return Response.json({}); }
