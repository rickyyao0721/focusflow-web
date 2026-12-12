import fs from 'node:fs';
import { resetDatabase } from './db.js';
import * as users from './repositories/users.repo.js';
import { hashPassword } from './services/auth.service.js';

// 僅供開發與展示：所有種子帳號使用同一組示範密碼，不得用於正式環境。
export const SEED_PASSWORD = process.env.SEED_PASSWORD || '12345678';

const PY1_TRANSCRIPT = JSON.parse(fs.readFileSync(new URL('./seedData/python-v1.transcript.json', import.meta.url), 'utf8'));
const PY2_TRANSCRIPT = JSON.parse(fs.readFileSync(new URL('./seedData/python-v2.transcript.json', import.meta.url), 'utf8'));
const SQL_TRANSCRIPT = JSON.parse(fs.readFileSync(new URL('./seedData/sql-intro.transcript.json', import.meta.url), 'utf8'));

const SEED_USERS = [
  { name: '系統管理員', email: 'admin@test.com', role: 'admin' },
  { name: '王老師', email: 'teacher@test.com', role: 'teacher' },
  { name: '陳小明', email: 'student1@test.com', role: 'student' },
  { name: '林小華', email: 'student2@test.com', role: 'student' },
];

export async function seedBase({ reset = false } = {}) {
  if (reset) await resetDatabase();
  const passwordHash = await hashPassword(SEED_PASSWORD);
  const created = {};
  for (const u of SEED_USERS) {
    created[u.email] = await users.ensureByEmail({ ...u, passwordHash });
  }
  return created;
}

// 開發展示用：建立一門已發布的示範課程、一支處理完成的影片（含逐字稿片段）並讓兩位示範學生修課，
// 讓問答、引用跳轉、儀表板一開始就有內容可看。僅供 dev.js 使用，測試不會呼叫。
export async function seedDemo(created) {
  return loadDemoCourses(created['teacher@test.com'], [created['student1@test.com'], created['student2@test.com']]);
}

// 載入示範課程（含真實 YouTube 字幕逐字稿）。teacher 為課程擁有者；students 會被指派修課（可為空）。
// 以課程標題判斷是否已存在，重複執行不會重複建立。
export async function loadDemoCourses(teacher, students = []) {
  const { query } = await import('./db/sql.js');
  const exist = await query("SELECT 1 FROM courses WHERE teacher_id = $1 AND title IN ('示範課程：資料庫入門', '示範課程：Python 入門')", [teacher.id]);
  if (exist.rowCount) return null; // 已載入過
  const courses = await import('./repositories/courses.repo.js');
  const videosRepo = await import('./repositories/videos.repo.js');
  const enrollments = await import('./repositories/enrollments.repo.js');
  // 建立「已處理完成」的 YouTube 影片並掛載到課程。
  const addVideo = async (course, teacher, data) => {
    const v = await videosRepo.insert({ courseId: course.id, uploadedBy: teacher.id, sourceType: 'youtube', ...data });
    await videosRepo.transition(v.id, 'queued', 'completed', { startedAt: new Date(), completedAt: new Date() });
    await courses.mountVideo(course.id, v.id);
    return videosRepo.findById(v.id);
  };
  const { replaceSegments } = await import('./services/segment.service.js');
  const course = await courses.insert({
    title: '示範課程：資料庫入門',
    description: '兩個章節：第 1 章 SQL 十四分鐘速成班、第 2 章 3 分鐘學會 ER 圖。每章有獨立頁面（影片、逐字稿、問答）。逐字稿取自 YouTube 字幕，ER 章為自動字幕，可能有辨識錯誤。',
    teacherId: teacher.id, status: 'published',
  });
  const video = await addVideo(course, teacher, {
    title: 'SQL 十四分鐘速成班',
    sourceUrl: 'https://www.youtube.com/watch?v=G_zGBR0mQmE&t=159s', youtubeVideoId: 'G_zGBR0mQmE', startSec: 159,
    durationSec: 840,
  });
  // 逐字稿取自該影片的 YouTube 字幕（時間標記為影片實際時間）；原檔的章節標題行未收錄。
  await replaceSegments(video, SQL_TRANSCRIPT);
  for (const st of students) await enrollments.assign(st.id, course.id, teacher.id);
  // 第 2 章（同一門課程的第二支影片）：ER 圖。逐字稿取自該影片的 YouTube 自動字幕（已轉為繁體），自動字幕可能有辨識錯誤。
  const video2 = await addVideo(course, teacher, {
    title: '3 分钟学会 ER图   001   3 分钟学会 ER图',
    sourceUrl: 'https://www.youtube.com/watch?v=oYf6ajqZMTo', youtubeVideoId: 'oYf6ajqZMTo', startSec: 0,
    durationSec: 180,
  });
  await replaceSegments(video2, [
    { startSec: 0, endSec: 8, text: '今天我們一起學習一下ER圖，首先我們來了解一下ER圖的基本概念，實體用矩形表示' },
    { startSec: 8, endSec: 15, text: '矩形內寫實體名，一般用名詞，屬性用橢圓表示，橢圓內寫屬性，為了更好的理解' },
    { startSec: 15, endSec: 24, text: '這裡準備一個例子來幫助理解，以學生為例，學生是一個實體，用矩形表示，矩形內寫上學生' },
    { startSec: 24, endSec: 32, text: '學生還有性別，這個屬性用橢圓表示，橢圓內寫上性別，是學生就會用試卷考試' },
    { startSec: 32, endSec: 41, text: '試卷也是一個實體，用矩形表示，矩形內寫上試卷，為了表示這兩個實體的關係，需要用菱形把學生和試卷聯繫起來' },
    { startSec: 41, endSec: 49, text: '菱形內寫上考試，一般用動詞，接下來我們看看兩個實體之間的關係，兩個實體之間的關係' },
    { startSec: 49, endSec: 57, text: '有時候是一對一，有時候是一對多，有時候是多對多，我們通過兩個實體之間的關係作為例子' },
    { startSec: 57, endSec: 64, text: '給大家詳細的講一下，比如數學老師送你一張數學試卷，現在你和數學試卷就是一對一的關係' },
    { startSec: 64, endSec: 72, text: '數學老師和語文老師都送給你一張試卷，那現在你和這些試卷就是一對多的關係，期末考試的時候' },
    { startSec: 72, endSec: 80, text: '很多學生在一起做幾套試卷，這種情況就是多對多了，上面講的是兩個實體之間的關係' },
    { startSec: 80, endSec: 89, text: '這裡我們看看兩個以上的實體關係，以三個實體之間的關係為例，首先我們講一下三個實體之間一對多的例子' },
    { startSec: 89, endSec: 97, text: '這個例子中的三個實體分別是課程，教師，參考書，一門課程可以有很多教師講授' },
    { startSec: 97, endSec: 104, text: '一個教師講授一門課程，一門課程可以使用多本參考書，每本參考書針對一門課程' },
    { startSec: 104, endSec: 112, text: '接著是三個實體之間是多對多的關係，這個例子中的三個實體分別是供應商，項目，零件' },
    { startSec: 112, endSec: 120, text: '一個供應商可以對多個項目供貨，每個項目可以有多個供應商，所以供應商和項目之間是多對多的關係' },
    { startSec: 120, endSec: 128, text: '一個供應商可以供應多個零件，一個零件也可以由多個供應商供應，所以供應商和零件也是多對多的關係' },
    { startSec: 128, endSec: 136, text: '同時三個實體之間還有一對一對N的關係，一對一對一的關係，例子放在這裡就不一一介紹了' },
    { startSec: 136, endSec: 144, text: '除了有兩個和兩個以上的實體關係，還有單個實體的，你可能會好奇單個實體之間有什麼關係' },
    { startSec: 144, endSec: 150, text: '比如班長管理學生，一個班有一個班長，一個班長管理多個學生，同時班長也是學生' },
    { startSec: 150, endSec: 159, text: '所以可以理解為一個學生管理多個學生，這就是一對多的關係，當然還有多對多的關係，比如一個班上有語文課代表' },
    { startSec: 159, endSec: 168, text: '數學課代表，英語課代表，學生要被多個課代表管理，同時課代表也是學生，所以這就是多對多的關係' },
    { startSec: 168, endSec: 175, text: '這就是這個視頻的所有內容了，如果覺得對你有幫助，可以點一個贊或者轉發分享或者發一條彈幕' },
    { startSec: 175, endSec: 180, text: '都是對我最好的鼓勵和支持' },
  ]);
  // 第二門課：Python 入門（兩支影片、兩個章節頁面）。逐字稿取自影片的 YouTube 字幕。
  const pyCourse = await courses.insert({
    title: '示範課程：Python 入門',
    description: '兩個章節：第 1 章 安裝 Python 與 PyCharm、第 2 章 變數與資料型態。每章有獨立頁面（影片、逐字稿、問答）。逐字稿取自 YouTube 字幕。',
    teacherId: teacher.id, status: 'published',
  });
    for (const [title, id, dur, tr] of [
    ['Python 入門 1：安裝 Python 與 PyCharm', 'zD7dXqE-VVA', 175, PY1_TRANSCRIPT],
    ['Python 入門 2：變數與資料型態', 'eUNHOcw-2MA', 520, PY2_TRANSCRIPT],
  ]) {
    const v = await addVideo(pyCourse, teacher, {
      title,
      sourceUrl: `https://www.youtube.com/watch?v=${id}`, youtubeVideoId: id, startSec: 0,
      durationSec: dur,
    });
    await replaceSegments(v, tr);
  }
  for (const st of students) await enrollments.assign(st.id, pyCourse.id, teacher.id);
  return course;
}
