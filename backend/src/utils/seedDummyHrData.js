// One-off local dev helper: fills the local Mongo with dummy HR data (departments, employees, attendance, leave,
// tasks, announcements, chat threads+messages, notifications) so every HR screen has something to look at.
// Not wired into the app or the test suite - run it directly: `node src/utils/seedDummyHrData.js`.
import crypto from 'crypto';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';
import UserModel from '../models/User.js';
import DepartmentModel from '../models/Department.js';
import AttendanceModel from '../models/Attendance.js';
import LeaveModel from '../models/Leave.js';
import DailyTaskModel from '../models/DailyTask.js';
import AnnouncementModel from '../models/Announcement.js';
import ChatThreadModel from '../models/ChatThread.js';
import ChatMessageModel from '../models/ChatMessage.js';
import NotificationModel from '../models/Notification.js';
import MediaModel from '../models/Media.js';
import { encryptText } from './chatCrypto.js';

const istDateStr = (daysAgo = 0) => {
  const d = new Date(Date.now() - daysAgo * 86400000 + 5.5 * 3600000);
  return d.toISOString().slice(0, 10);
};
const istTime = (daysAgo, hh, mm) => new Date(`${istDateStr(daysAgo)}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`).getTime() - 5.5 * 3600000;

const employeeIdFor = (user) => `EMP-${String(user._id).slice(-6).toUpperCase()}`;

// A tiny 2x2 red PNG, just so a chat attachment has something real to fetch/preview.
const DUMMY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAC0lEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64'
);

async function run() {
  await connectDB();
  console.log(`[Seed] Connected to ${mongoose.connection.name}`);

  const admin = await UserModel.findOne({ role: 'Admin' }).sort({ createdAt: 1 });
  if (!admin) throw new Error('No Admin user found - log in once (or set ADMIN_EMAIL/ADMIN_PASSWORD) before seeding.');

  // --- Departments -----------------------------------------------------------------------------
  const deptDefs = [
    { name: 'Sales', code: 'SAL' },
    { name: 'Operations', code: 'OPS' },
    { name: 'Marketing', code: 'MKT' },
    { name: 'Accounts', code: 'ACC' }
  ];
  const departments = {};
  for (const d of deptDefs) {
    departments[d.name] = await DepartmentModel.findOneAndUpdate(
      { name: d.name },
      { $setOnInsert: { ...d, active: true } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  // --- Employees ---------------------------------------------------------------------------------
  const peopleDefs = [
    { first: 'Bhushan', last: 'Doshi', email: 'bhushan.doshi@7heaven.local', dept: 'Sales', role: 'Sales' },
    { first: 'Jitesh', last: 'Bawaskar', email: 'jitesh.bawaskar@7heaven.local', dept: 'Marketing', role: 'Sales' },
    { first: 'Rahul', last: 'Kumar', email: 'rahul.kumar@7heaven.local', dept: 'Operations', role: 'Ops' },
    { first: 'Ankit', last: 'Patel', email: 'ankit.patel@7heaven.local', dept: 'Marketing', role: 'Sales' },
    { first: 'Sneha', last: 'Patil', email: 'sneha.patil@7heaven.local', dept: 'Accounts', role: 'Viewer' }
  ];
  const people = [admin];
  for (const p of peopleDefs) {
    let user = await UserModel.findOne({ email: p.email });
    if (!user) {
      user = new UserModel({
        email: p.email,
        password: 'Dummy@12345',
        firstName: p.first,
        lastName: p.last,
        role: p.role,
        department: departments[p.dept]._id,
        hrStatus: 'verified',
        hrProfile: { mobile: '9800000000', bloodGroup: 'O+', currentAddress: 'Indore, MP' }
      });
      user.employeeId = employeeIdFor(user);
      await user.save();
      console.log(`[Seed] Created employee ${p.email} / Dummy@12345`);
    }
    people.push(user);
  }
  // Rahul (Ops) manages Operations; Jitesh (Marketing) manages Marketing - gives the leave-approval flow someone to test.
  const rahul = people.find((p) => p.email === 'rahul.kumar@7heaven.local');
  const jitesh = people.find((p) => p.email === 'jitesh.bawaskar@7heaven.local');
  await DepartmentModel.updateOne({ _id: departments.Operations._id }, { managerId: rahul._id });
  await DepartmentModel.updateOne({ _id: departments.Marketing._id }, { managerId: jitesh._id });

  const byEmail = (email) => people.find((p) => p.email === email);
  const bhushan = byEmail('bhushan.doshi@7heaven.local');
  const ankit = byEmail('ankit.patel@7heaven.local');
  const sneha = byEmail('sneha.patil@7heaven.local');

  // --- Attendance (today + a few prior days) ------------------------------------------------------
  const checkIns = [
    { user: bhushan, hh: 9, mm: 12 },
    { user: jitesh, hh: 9, mm: 20 },
    { user: ankit, hh: 9, mm: 30 }
  ];
  for (const c of checkIns) {
    await AttendanceModel.findOneAndUpdate(
      { user: c.user._id, date: istDateStr(0) },
      {
        $setOnInsert: {
          user: c.user._id,
          date: istDateStr(0),
          checkIn: { time: new Date(istTime(0, c.hh, c.mm)), lat: 22.7196, lng: 75.8577, accuracy: 20 },
          status: 'present'
        }
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  }
  await AttendanceModel.findOneAndUpdate(
    { user: rahul._id, date: istDateStr(0) },
    { $setOnInsert: { user: rahul._id, date: istDateStr(0), status: 'absent' } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  await AttendanceModel.findOneAndUpdate(
    { user: sneha._id, date: istDateStr(0) },
    { $setOnInsert: { user: sneha._id, date: istDateStr(0), status: 'on_leave' } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  // A short back-history for Bhushan so the monthly calendar isn't empty.
  for (let d = 1; d <= 6; d++) {
    const status = d === 3 ? 'on_leave' : d === 5 ? 'half_day' : 'present';
    await AttendanceModel.findOneAndUpdate(
      { user: bhushan._id, date: istDateStr(d) },
      {
        $setOnInsert: {
          user: bhushan._id,
          date: istDateStr(d),
          status,
          checkIn: status === 'on_leave' ? {} : { time: new Date(istTime(d, 9, 15)) }
        }
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  }

  // --- Leave ---------------------------------------------------------------------------------------
  await LeaveModel.findOneAndUpdate(
    { user: rahul._id, fromDate: istDateStr(-0) },
    {
      $setOnInsert: {
        user: rahul._id,
        type: 'casual',
        fromDate: istDateStr(0),
        toDate: istDateStr(0),
        reason: 'Family function',
        status: 'pending',
        appliedAt: new Date()
      }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  await LeaveModel.findOneAndUpdate(
    { user: sneha._id, fromDate: istDateStr(0) },
    {
      $setOnInsert: {
        user: sneha._id,
        type: 'earned',
        fromDate: istDateStr(0),
        toDate: istDateStr(0),
        reason: 'Personal work',
        status: 'approved',
        approver: admin._id,
        decidedAt: new Date(),
        appliedAt: new Date()
      }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  await LeaveModel.findOneAndUpdate(
    { user: ankit._id, fromDate: istDateStr(-2) },
    {
      $setOnInsert: {
        user: ankit._id,
        type: 'sick',
        fromDate: istDateStr(-2),
        toDate: istDateStr(-1),
        reason: 'Fever',
        status: 'approved',
        approver: jitesh._id,
        decidedAt: new Date(),
        appliedAt: new Date()
      }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );

  // --- Daily tasks -----------------------------------------------------------------------------------
  const taskDefs = [
    { title: 'Update website gallery', assignedTo: ankit, priority: 'medium', status: 'pending' },
    { title: 'Prepare attendance report', assignedTo: jitesh, priority: 'high', status: 'in_progress' },
    { title: 'Reconcile vendor invoices', assignedTo: sneha, priority: 'medium', status: 'pending' },
    { title: 'Follow up on Goa itinerary', assignedTo: rahul, priority: 'low', status: 'done', completedAt: new Date() },
    { title: 'Call back lead - Indore resort', assignedTo: bhushan, priority: 'high', status: 'pending' }
  ];
  for (const t of taskDefs) {
    await DailyTaskModel.findOneAndUpdate(
      { title: t.title, assignedTo: t.assignedTo._id },
      {
        $setOnInsert: {
          title: t.title,
          assignedTo: t.assignedTo._id,
          assignedBy: admin._id,
          assignedByName: `${admin.firstName} ${admin.lastName}`,
          dueDate: istDateStr(-2),
          priority: t.priority,
          status: t.status,
          completedAt: t.completedAt || null
        }
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  }

  // --- Announcements --------------------------------------------------------------------------------
  await AnnouncementModel.findOneAndUpdate(
    { title: 'Office closed for Christmas' },
    {
      $setOnInsert: {
        title: 'Office closed for Christmas',
        body: 'The office will remain closed on 25th Dec. Wishing everyone a great holiday!',
        pinned: true,
        createdBy: String(admin._id),
        createdByName: `${admin.firstName} ${admin.lastName}`
      }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  await AnnouncementModel.findOneAndUpdate(
    { title: 'New HR portal is live' },
    {
      $setOnInsert: {
        title: 'New HR portal is live',
        body: 'You can now mark attendance, apply for leave, and chat with the team right here in HR Management.',
        pinned: false,
        createdBy: String(admin._id),
        createdByName: `${admin.firstName} ${admin.lastName}`
      }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );

  // --- A tiny dummy image attachment, for the chat attachment preview -----------------------------
  let media = await MediaModel.findOne({ purpose: 'hr_chat', createdBy: String(admin._id) });
  if (!media) {
    const sha256 = crypto.createHash('sha256').update(DUMMY_PNG).digest('hex');
    media = await MediaModel.create({
      token: crypto.randomBytes(16).toString('hex'),
      mime: 'image/png',
      width: 2,
      height: 2,
      size: DUMMY_PNG.length,
      sha256,
      purpose: 'hr_chat',
      data: DUMMY_PNG,
      createdBy: String(admin._id),
      createdByName: `${admin.firstName} ${admin.lastName}`
    });
  }

  // --- Chat: one direct thread, one group thread -----------------------------------------------------
  const directWith = async (a, b, lines) => {
    let thread = await ChatThreadModel.findOne({ type: 'direct', participants: { $all: [a._id, b._id], $size: 2 } });
    if (thread) return thread;
    thread = await ChatThreadModel.create({ type: 'direct', participants: [a._id, b._id], createdBy: a._id });
    for (const line of lines) {
      const { ciphertext, iv, authTag } = encryptText(line.text);
      await ChatMessageModel.create({
        thread: thread._id,
        sender: line.from._id,
        senderName: `${line.from.firstName} ${line.from.lastName}`,
        ciphertext,
        iv,
        authTag,
        readBy: [{ user: line.from._id }]
      });
    }
    thread.lastMessageAt = new Date();
    await thread.save();
    return thread;
  };

  await directWith(bhushan, ankit, [
    { from: ankit, text: 'Also, can we include the new resorts in the list?' },
    { from: bhushan, text: 'Yes, adding them by EOD.' }
  ]);

  let group = await ChatThreadModel.findOne({ type: 'group', name: 'Marketing Team' });
  if (!group) {
    group = await ChatThreadModel.create({
      type: 'group',
      name: 'Marketing Team',
      participants: [bhushan._id, jitesh._id, ankit._id, admin._id],
      createdBy: admin._id
    });
    const groupLines = [
      { from: jitesh, text: 'Let\u2019s plan the next campaign for Indore region.' },
      { from: bhushan, text: 'Perfect! I\u2019ll share the draft soon.' },
      { from: ankit, text: 'Great \uD83D\uDC4D' }
    ];
    for (const line of groupLines) {
      const { ciphertext, iv, authTag } = encryptText(line.text);
      await ChatMessageModel.create({
        thread: group._id,
        sender: line.from._id,
        senderName: `${line.from.firstName} ${line.from.lastName}`,
        ciphertext,
        iv,
        authTag,
        readBy: [{ user: line.from._id }]
      });
    }
    // A message with an image attachment, so the attachment preview can be checked too.
    const { ciphertext, iv, authTag } = encryptText('Campaign mood board attached.');
    await ChatMessageModel.create({
      thread: group._id,
      sender: jitesh._id,
      senderName: `${jitesh.firstName} ${jitesh.lastName}`,
      ciphertext,
      iv,
      authTag,
      attachments: [{ token: media.token, mime: media.mime, width: media.width, height: media.height, size: media.size }],
      readBy: [{ user: jitesh._id }]
    });
    group.lastMessageAt = new Date();
    await group.save();
  }

  // --- Notifications for the admin ------------------------------------------------------------------
  await NotificationModel.findOneAndUpdate(
    { user: admin._id, title: 'Leave approved for Ankit' },
    { $setOnInsert: { user: admin._id, type: 'leave_decided', title: 'Leave approved for Ankit', body: 'Sick leave, 2 days', link: '/hr/leave', read: false } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  await NotificationModel.findOneAndUpdate(
    { user: admin._id, title: 'New task assigned: Update website gallery' },
    { $setOnInsert: { user: admin._id, type: 'task_assigned', title: 'New task assigned: Update website gallery', body: 'Assigned to Ankit Patel', link: '/hr/tasks', read: false } },
    { upsert: true, setDefaultsOnInsert: true }
  );

  console.log('[Seed] Done. Employees:', people.map((p) => p.email).join(', '));
  console.log('[Seed] Every seeded employee\'s password is Dummy@12345');
  await disconnectDB();
}

run().catch((err) => {
  console.error('[Seed] Failed:', err);
  process.exit(1);
});
