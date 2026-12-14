import { NextResponse } from "next/server";
import { db, examScheduleEntries, examSchedules } from "@/db";
import { eq, and, inArray } from "drizzle-orm";
import { getSessionUser } from "@/lib/session";

const normalize = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase("id-ID").replace(/\s+/g, " ");
const entryKey = (item: any) => [item.tanggal, item.jam, item.kodeMk ?? item.kode_mk, item.mataKuliah ?? item.mata_kuliah, item.golongan, item.ruang]
  .map(normalize).join("|");

export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const scheduleId = searchParams.get("scheduleId");

    if (!scheduleId) {
      return NextResponse.json({ error: "scheduleId is required" }, { status: 400 });
    }

    const list = await db.query.examScheduleEntries.findMany({
      where: and(
        eq(examScheduleEntries.examScheduleId, scheduleId),
        eq(examScheduleEntries.userId, user.id)
      ),
      orderBy: (ese, { asc }) => [asc(ese.hari), asc(ese.jam)],
    });

    return NextResponse.json(list);
  } catch (error: any) {
    console.error("GET /api/exams/entries error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();

    if (Array.isArray(body)) {
      if (body.some((item: any) => !item.scheduleId)) {
        return NextResponse.json({ error: "scheduleId is required for all entries" }, { status: 400 });
      }

      const scheduleIds = Array.from(new Set(body.map((item: any) => item.scheduleId)));
      const userSchedules = await db.query.examSchedules.findMany({
        where: and(inArray(examSchedules.id, scheduleIds), eq(examSchedules.userId, user.id)),
        columns: { id: true },
      });
      const validScheduleIds = new Set(userSchedules.map((s) => s.id));
      if (scheduleIds.some((id) => !validScheduleIds.has(id))) {
        return NextResponse.json({ error: "Jadwal ujian tidak ditemukan atau bukan milik Anda." }, { status: 403 });
      }

      const existing = scheduleIds.length ? await db.query.examScheduleEntries.findMany({
        where: and(inArray(examScheduleEntries.examScheduleId, scheduleIds), eq(examScheduleEntries.userId, user.id)),
      }) : [];
      const knownKeys = new Set(existing.map((entry) => `${entry.examScheduleId}|${entryKey(entry)}`));
      const uniqueBody = body.filter((item: any) => {
        const key = `${item.scheduleId}|${entryKey(item)}`;
        if (knownKeys.has(key)) return false;
        knownKeys.add(key);
        return true;
      });
      if (uniqueBody.length === 0) return NextResponse.json([]);

      const inserted = await db
        .insert(examScheduleEntries)
        .values(
          uniqueBody.map((item: any) => ({
            examScheduleId: item.scheduleId,
            userId: user.id,
            hari: item.hari || "",
            tanggal: item.tanggal || "",
            jam: item.jam || "",
            semester: item.semester || "",
            golongan: item.golongan || "",
            kodeMk: item.kodeMk || item.kode_mk || "",
            mataKuliah: item.mataKuliah || item.mata_kuliah || "",
            ruang: item.ruang || "",
            pengawas: Array.isArray(item.pengawas) ? item.pengawas.join(', ') : (item.pengawas || ""),
          }))
        )
        .returning();

      return NextResponse.json(inserted);
    }

    const { scheduleId, hari, tanggal, jam, semester, golongan, kodeMk, mataKuliah, ruang, pengawas } = body;

    if (!scheduleId) {
      return NextResponse.json({ error: "scheduleId is required" }, { status: 400 });
    }

    const userSchedule = await db.query.examSchedules.findFirst({
      where: and(eq(examSchedules.id, scheduleId), eq(examSchedules.userId, user.id)),
      columns: { id: true },
    });
    if (!userSchedule) {
      return NextResponse.json({ error: "Jadwal ujian tidak ditemukan atau bukan milik Anda." }, { status: 403 });
    }

    const duplicates = await db.query.examScheduleEntries.findMany({
      where: and(eq(examScheduleEntries.examScheduleId, scheduleId), eq(examScheduleEntries.userId, user.id)),
    });
    if (duplicates.some((entry) => entryKey(entry) === entryKey(body))) {
      return NextResponse.json({ error: "Jadwal ini sudah ada." }, { status: 409 });
    }

    const [newEntry] = await db
      .insert(examScheduleEntries)
      .values({
        examScheduleId: scheduleId,
        userId: user.id,
        hari: hari || "",
        tanggal: tanggal || "",
        jam: jam || "",
        semester: semester || "",
        golongan: golongan || "",
        kodeMk: kodeMk || "",
        mataKuliah: mataKuliah || "",
        ruang: ruang || "",
        pengawas: Array.isArray(pengawas) ? pengawas.join(', ') : (pengawas || ""),
      })
      .returning();

    return NextResponse.json(newEntry);
  } catch (error: any) {
    console.error("POST /api/exams/entries error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { id, ...updates } = body;

    if (!id) {
      return NextResponse.json({ error: "ID is required" }, { status: 400 });
    }

    // Map frontend fields (e.g. kode_mk, mata_kuliah) to Drizzle schema camelCase equivalents
    const dbUpdates: any = {
      updatedAt: new Date(),
    };
    if (updates.hari !== undefined) dbUpdates.hari = updates.hari;
    if (updates.tanggal !== undefined) dbUpdates.tanggal = updates.tanggal;
    if (updates.jam !== undefined) dbUpdates.jam = updates.jam;
    if (updates.semester !== undefined) dbUpdates.semester = updates.semester;
    if (updates.golongan !== undefined) dbUpdates.golongan = updates.golongan;
    if (updates.kodeMk !== undefined) dbUpdates.kodeMk = updates.kodeMk;
    if (updates.kode_mk !== undefined) dbUpdates.kodeMk = updates.kode_mk;
    if (updates.mataKuliah !== undefined) dbUpdates.mataKuliah = updates.mataKuliah;
    if (updates.mata_kuliah !== undefined) dbUpdates.mataKuliah = updates.mata_kuliah;
    if (updates.ruang !== undefined) dbUpdates.ruang = updates.ruang;
    if (updates.pengawas !== undefined) dbUpdates.pengawas = Array.isArray(updates.pengawas) ? updates.pengawas.join(', ') : (updates.pengawas || "");

    const [updatedEntry] = await db
      .update(examScheduleEntries)
      .set(dbUpdates)
      .where(and(
        eq(examScheduleEntries.id, id),
        eq(examScheduleEntries.userId, user.id)
      ))
      .returning();

    if (!updatedEntry) {
      return NextResponse.json({ error: "Entry not found or unauthorized" }, { status: 404 });
    }

    return NextResponse.json(updatedEntry);
  } catch (error: any) {
    console.error("PUT /api/exams/entries error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "ID is required" }, { status: 400 });
    }

    await db
      .delete(examScheduleEntries)
      .where(and(
        eq(examScheduleEntries.id, id),
        eq(examScheduleEntries.userId, user.id)
      ));

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/exams/entries error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
