# העלאת תמהיד לשרת פרטי (VPS)

המדריך מניח:

- שרת **Ubuntu 22.04 או 24.04**;
- דומיין שמצביע לכתובת ה-IP של השרת (רשומת `A`);
- בסיס הנתונים ב-**MongoDB Atlas**.

את כל הפקודות מריצים בשרת, אלא אם כתוב אחרת.

> אל תשמור סיסמאות, מפתחות או מספרי זהות אמיתיים בקבצים שבתיקייה הזו. ה-repo פומבי.
> הסודות נמצאים רק ב-`server/config/.env` בשרת.

---

## לפני שמתחילים (על המחשב שלך)

1. **גיבוי ב-Atlas:** Atlas ← Cluster ← Backup ← "Take Snapshot Now".
2. **העברת ההרשאות** (פעם אחת, אחרי הגיבוי), מתוך התיקייה `server`:
   ```bash
   node scripts/migratePermissions.js --apply
   ```
3. **Push** של הקוד ל-GitHub, כדי שהשרת יוכל למשוך אותו.

## 1. הכנת השרת (פעם אחת)

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
```

**חומת אש:** פותחים רק SSH ו-nginx. פורט 5000 נשאר סגור מבחוץ.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

## 2. הורדת הקוד

```bash
cd /var/www
sudo git clone https://github.com/Aymanw1998/Tamheed-Association-System.git tamheed
sudo chown -R $USER:$USER /var/www/tamheed
cd /var/www/tamheed
```

## 3. קובץ ההגדרות של השרת

```bash
cp server/config/.env.example server/config/.env
nano server/config/.env
```

| משתנה | ערך בשרת |
| --- | --- |
| `NODE_ENV` | `production` |
| `SERVE_CLIENT` | `true` (השרת מגיש גם את האתר) |
| `ALLOWED_ORIGINS` | ריק |
| `CLIENT_URL` | `https://הדומיין-שלך` |
| `MONGO_URI` | הכתובת מ-Atlas (`mongodb+srv://...`) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | **חדשים**, שתי מחרוזות אקראיות ארוכות (הפקודה בקובץ) |
| `PASSWORD_ENC_KEY_HEX` | **בדיוק אותו ערך כמו היום.** אם הוא ישתנה, אף אחד לא יוכל להיכנס |
| `SYSTEM_ADMIN_TZ`, `SYSTEM_ADMIN_PASSWORD`, `SYSTEM_ADMIN_EMAIL` | הערכים האמיתיים |
| `SMTP_*` | פרטי שרת המייל |
| `GOOGLE_REDIRECT_URI` | `https://הדומיין-שלך/api/storage/google/callback` |
| `STORAGE_SIGNED_URL_SECRET`, `STORAGE_SHARE_LINK_SECRET` | מחרוזות אקראיות חדשות |
| `AI_ENABLED` | `false` (אלא אם תרצה להפעיל) |

הגנה על הקובץ:

```bash
chmod 600 server/config/.env
```

## 4. Atlas ו-Google

- **Atlas:** ב-Network Access ← Add IP Address מוסיפים את כתובת ה-IP של השרת.
- **Google Cloud Console:** ב-OAuth Client מוסיפים ל-Authorized redirect URIs את
  `https://הדומיין-שלך/api/storage/google/callback`.

## 5. התקנה, בנייה והפעלה

```bash
bash deploy/update.sh
pm2 startup        # להריץ את הפקודה שהוא מדפיס, כדי שהשרת יעלה אחרי אתחול
```

בדיקה:

```bash
pm2 logs tamheed --lines 50
curl -s http://127.0.0.1:5000/api/health
```

## 6. nginx ו-HTTPS

```bash
sudo cp deploy/nginx-tamheed.conf /etc/nginx/sites-available/tamheed
sudo sed -i 's/example.org/הדומיין-שלך/' /etc/nginx/sites-available/tamheed
sudo ln -s /etc/nginx/sites-available/tamheed /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d הדומיין-שלך
```

## موقع الرياضة

אתר הספורט יושב על אותו שרת, ומזוהה לפי שם המארח (`sport.<domain>`).

1. **DNS:** מוסיפים רשומת `A` בשם `sport` שמצביעה על כתובת ה-IP של השרת (כמו הדומיין הראשי).
2. **System (passkeys):** add `SYSTEM_HOST=system.<domain>` to `server/config/.env`, or fingerprint and face sign-in does not work on the main site.
2. **nginx:** בהתקנה חדשה, הבלוק השני בקובץ `deploy/nginx-tamheed.conf` כבר נכלל בסעיף 6, וה-`sed` שם מחליף גם את `sport.example.org` לשם הדומיין שלך. בשרת שכבר פועל, certbot כבר שינה את הקובץ `/etc/nginx/sites-available/tamheed`, ולכן אין להעתיק אותו מחדש. מוסיפים לסוף הקובץ רק את בלוק ה-`server` של הספורט (עם שם הדומיין שלך), ואז מריצים `sudo nginx -t && sudo systemctl reload nginx`. אחר כך מפיקים תעודה:
   ```bash
   sudo certbot --nginx -d sport.<domain>
   ```
3. **קובץ ההגדרות** (`server/config/.env`): מוסיפים (או משנים) את המשתנים האלה:

   | משתנה | ערך בשרת |
   | --- | --- |
   | `SERVE_CLIENT` | `true` (חובה: בלי זה השרת לא מגיש את אתר הספורט) |
   | `SPORT_HOST` | `sport.<domain>` |
   | `SPORT_SESSION_SECRET` | מחרוזת ארוכה ואקראית, שנוצרת בפקודה הבאה |

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   הערך שמודפס הוא הסוד. מעתיקים אותו ל-`.env`, ולא שומרים אותו בשום מקום אחר.
4. **הפעלה מחדש עם הערכים החדשים:**
   ```bash
   pm2 restart tamheed --update-env
   ```
5. **בדיקה:**
   ```bash
   curl -sI https://sport.<domain>
   ```
   מצפים לתשובה `200` (או `302`) עם כותרות HTTPS. תשובת `502` פירושה שהשרת לא עלה, ואז בודקים `pm2 logs tamheed`.
6. **נתוני הדגמה (אופציונלי):** `cd server && node scripts/seedSportDemo.js --email=you@example.com` מוסיף תלמידים, שיעורי כדורגל ונוכחות לדוגמה כדי לנסות את האתר, ו-`node scripts/seedSportDemo.js --remove` מסיר רק אותם (כדורגל עצמו נשאר).

## אתר ה-IT

אתר ה-IT יושב על אותו שרת ומזוהה לפי שם המארח (`it.<domain>`). רק משתמשי IT נכנסים אליו (מספר זהות וסיסמה, ואחר כך קוד שנשלח למייל).

1. **DNS:** מוסיפים רשומת `A` בשם `it` שמצביעה על כתובת ה-IP של השרת (כמו הדומיין הראשי).
2. **nginx:** בהתקנה חדשה, הבלוק השלישי בקובץ `deploy/nginx-tamheed.conf` כבר נכלל בסעיף 6, וה-`sed` שם מחליף גם את `it.example.org` לשם הדומיין שלך. בשרת שכבר פועל לא מעתיקים את הקובץ מחדש: מוסיפים לסוף `/etc/nginx/sites-available/tamheed` רק את בלוק ה-`server` של ה-IT (עם שם הדומיין שלך), ואז מריצים `sudo nginx -t && sudo systemctl reload nginx`. אחר כך מפיקים תעודה:
   ```bash
   sudo certbot --nginx -d it.<domain>
   ```
3. **קובץ ההגדרות** (`server/config/.env`): מוסיפים (או משנים) את המשתנים האלה:

   | משתנה | ערך בשרת |
   | --- | --- |
   | `SERVE_CLIENT` | `true` (חובה: בלי זה השרת לא מגיש את אתר ה-IT) |
   | `IT_HOST` | `it.<domain>` |
   | `IT_SESSION_SECRET` | מחרוזת ארוכה ואקראית, שנוצרת בפקודה הבאה (בלי הסוד אף אחד לא יכול להיכנס לאתר, וזה מכוון) |
   | `SYSTEM_ADMIN_EMAIL` | המייל שמקבל את קוד הכניסה וההתראות של חשבון המערכת |

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   הערך שמודפס הוא הסוד. מעתיקים אותו ל-`.env`, ולא שומרים אותו בשום מקום אחר. הוא שונה מ-`SPORT_SESSION_SECRET`.
4. **כפתור המעבר בין האתרים:** הכפתור «النظام» באתר ה-IT פותח את האפליקציה היומיומית. כתובתה נקבעת בזמן הבנייה במשתנה `REACT_APP_SYSTEM_URL` (למשל `https://<domain>`). אם הוא ריק, האתר עובר ל-`system.<domain>`. בכיוון ההפוך, הכפתור «قسم الIT» במערכת עובר ל-`it.<domain>` (גם מ-`system.` וגם מ-`www.`), או ל-`REACT_APP_IT_URL` אם הוגדר. שני הכפתורים נמצאים בתפריט של השם. מגדירים אותו לפני `bash deploy/update.sh` (למשל `export REACT_APP_SYSTEM_URL=https://<domain>`), כי `update.sh` בונה גם את `apps/it`.
5. **הפעלה מחדש עם הערכים החדשים:**
   ```bash
   bash deploy/update.sh
   ```
   `update.sh` טוען מחדש את השרת, והשרת קורא את `.env` כשהוא עולה. אין צורך ב-`pm2 restart` (ומ-root הוא גם לא ימצא את התהליך, שרץ תחת המשתמש `tamheed`).
6. **בדיקה:**
   ```bash
   curl -sI https://it.<domain>
   ```
   מצפים לתשובה `200` עם כותרות HTTPS. תשובת `502` פירושה שהשרת לא עלה, ואז בודקים `pm2 logs tamheed`. הכתובת `/api/it/me` בדומיין הראשי חייבת להחזיר `404`.
7. **ניקוי הרשאות IT ישנות (פעם אחת, אחרי העדכון הזה):** לפני האתר הזה חשבון המערכת יכול היה לתת למשתמשים רגילים הרשאות שהן עכשיו של ה-IT בלבד. הן כבר לא נספרות, אבל נשארו שמורות. מריצים מתוך `server`:
   ```bash
   node scripts/migrateItGrants.js
   node scripts/migrateItGrants.js --apply
   ```
   הראשונה רק מציגה (חדר, מספר זהות ומפתחות), והשנייה מסירה את מפתחות ה-IT בלבד מההענקות ומההסרות, בכל החדרים, בלי לגעת בחשבון המערכת, ורושמת שורת ביקורת אחת לכל משתמש.
8. **כניסה ראשונה:** אחרי התקנה חדשה, ובכל פעם שסיסמת חשבון המערכת פגה, הבעלים חייב קודם להיכנס בדומיין הראשי ולהחליף אותה. עד אז הכניסה לאתר ה-IT עונה בתשובה כללית ולא שולחת קוד.
9. **השבתה או מחיקה של משתמש IT:** חשבון המערכת מסיר אותו קודם מה-IT באתר ה-IT («مستخدمو IT»), ורק אחר כך מנהל פועל באפליקציה היומיומית.
10. **פיתוח מקומי:** מריצים את השרת עם `IT_HOST=it.localhost` ו-`IT_SESSION_SECRET` כלשהו, ובתיקיית `apps/it` מריצים `npm start` (או `npm run it` מהשורש). פותחים `http://it.localhost:3002` (הדפדפן פותר את `*.localhost` למחשב המקומי). שרת הפיתוח מעביר את `/api` אל `http://localhost:5000` ומוסיף את שם המארח; לשם אחר קובעים `IT_DEV_HOST` (אותו ערך כמו `IT_HOST`), ולשרת אחר `IT_DEV_SERVER`.

## אתר האנשיד

אתר האנשיד (2026-11-27) יושב על אותו שרת ומזוהה לפי שם המארח (`nasheed.<domain>`). כל אחד קורא את האנשיד בלי כניסה. רק מי שיש לו לפחות אחת מההרשאות `nasheeds.create` (הוספה), `nasheeds.edit` (עריכה), `nasheeds.delete` (מחיקה לסל המחזור ושחזור) או `nasheeds.purge` (מחיקה לצמיתות) נכנס (מספר זהות וסיסמה של המערכת, בלי קוד במייל) כדי להוסיף, לערוך, למחוק ולבנות רשימה ל-PDF. האתר מבקש ממנועי החיפוש לא להציג אותו.

1. **DNS:** מוסיפים רשומת `A` בשם `nasheed` שמצביעה על כתובת ה-IP של השרת.
2. **nginx:** בהתקנה חדשה, הבלוק האחרון בקובץ `deploy/nginx-tamheed.conf` כבר נכלל בסעיף 6, וה-`sed` שם מחליף גם את `nasheed.example.org`. בשרת שכבר פועל לא מעתיקים את הקובץ מחדש: מוסיפים לסוף `/etc/nginx/sites-available/tamheed` רק את בלוק ה-`server` של האנשיד (עם שם הדומיין שלך), ואז מריצים `sudo nginx -t && sudo systemctl reload nginx`. אחר כך מפיקים תעודה:
   ```bash
   sudo certbot --nginx -d nasheed.<domain>
   ```
3. **קובץ ההגדרות** (`server/config/.env`):

   | משתנה | ערך בשרת |
   | --- | --- |
   | `NASHEED_HOST` | `nasheed.<domain>` |
   | `NASHEED_SESSION_SECRET` | מחרוזת ארוכה ואקראית חדשה (שונה מכל הסודות האחרים), מהפקודה הבאה |

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   בלי `NASHEED_HOST` אין אתר אנשיד בכלל. בלי הסוד הקריאה עובדת, אבל אף אחד לא יכול להיכנס.
4. **הפעלה מחדש עם הערכים החדשים:**
   ```bash
   bash deploy/update.sh
   pm2 restart tamheed --update-env
   ```
5. **מתן הגישה:** במערכת, בדף ההרשאות של המשתמש, בקבוצה «الأناشيد», מסמנים את מה שהוא צריך: «إضافة أنشودة», «تعديل أنشودة», «حذف أنشودة إلى سلة المحذوفات» (כולל שחזור), «حذف نهائي من سلة المحذوفات». ההרשאות ניתנות לאדם מסוים בלבד, לא לתפקיד.
6. **בדיקה:**
   ```bash
   curl -sI https://nasheed.<domain>
   ```
   מצפים ל-`200` עם הכותרת `X-Robots-Tag: noindex`. הכתובת `/api/nasheed/public` בדומיין הראשי חייבת להחזיר `404`.
7. **אנשודה שנמחקה:** אחרי מחיקה יש «تراجع» למשך 8 שניות. אחרי זה משחזרים אותה מ«سلة المحذوفات» של אתר האנשיד עצמו (`/trash`, הקישור בדף הראשי, 30 יום), עם אותה הרשאה. האנשיד לא מופיעים יותר בסל של המערכת הראשית (2026-11-30).
8. **חיבור וטיוטות (2026-12-03):** הכניסה לאתר האנשיד לא נגמרת כל עוד משתמשים בה: העוגייה תקפה לשנה ומתחדשת בבקשה הראשונה בכל יום. נעילה, הוצאת ההרשאה או החלפת סיסמה עדיין מנתקות מיד. מה שמקלידים ב«إضافة أنشودة» או ב«تعديل أنشودة» נשמר במכשיר תוך כדי הקלדה, וחוזר אחרי ניתוק, רענון או סגירת הלשונית. «خروج» מוחק אותו.
9. **הקלטות (2026-12-03):** לכל אנשודה אפשר לצרף הקלטה אחת (MP3) (מי שיש לו `nasheeds.edit`, במסך העריכה). הקבצים נשמרים כקבצים פרטיים ב-Google Drive של העמותה, בתיקייה `Tamheed-Anasheed/audio`, ולכן Google Drive חייב להיות מחובר (כמו לעמוד הקבצים). הם לא נכללים בגיבוי של MongoDB, אלא נשמרים ב-Drive. אפשר לשנות ב-`server/config/.env`:

   | משתנה | ברירת מחדל |
   | --- | --- |
   | `NASHEED_AUDIO_FOLDER` | `Tamheed-Anasheed/audio` |

   בשרת שכבר פועל מוסיפים לבלוק ה-`server` של האנשיד ב-`/etc/nginx/sites-available/tamheed` את שני בלוקי ה-`location` של ההקלטות מ-`deploy/nginx-tamheed.conf` (בלעדיהם העלאה של יותר מ-1MB נכשלת), ומריצים `sudo nginx -t && sudo systemctl reload nginx`.

   **הקלטה מכל קובץ או קישור, עם חיתוך (2026-12-05; YouTube מ-2026-12-04):** במסך העריכה אפשר להעלות כל קובץ שמע או וידאו (סרטון מהטלפון, הודעה קולית מוואטסאפ, m4a, wav ועוד), או להדביק קישור לסרטון אחד מ-YouTube, פייסבוק, אינסטגרם, טיקטוק, SoundCloud, X או Vimeo. אפשר גם לבחור קטע («من» / «إلى»). השרת הופך את הקול ל-MP3 ושומר אותו. קובץ MP3 בלי חיתוך נשמר כמו שהוא. אין הגבלה על גודל או אורך. המרה שנתקעת נעצרת אחרי 30 דקות, ורק המרה אחת רצה בכל רגע. צריך בשרת:

   - `ffmpeg`, פעם אחת, כ-root: `sudo apt install -y ffmpeg`. אפשר להצביע על קובץ אחר עם `FFMPEG_PATH` ב-`server/config/.env`.
   - `yt-dlp`: `deploy/update.sh` מוריד אותו ל-`server/bin/yt-dlp` ומעדכן אותו בכל עדכון, כי האתרים משתנים לעתים קרובות. כישלון שם לא עוצר את העדכון, רק מדפיס `WARNING`. אפשר להצביע על קובץ אחר עם `YTDLP_PATH` ב-`server/config/.env`.
   - מקום פנוי בדיסק (תיקיית הקבצים הזמניים של המערכת) בגודל הקובץ הגדול ביותר שמעלים, ועוד מעט. הקבצים הזמניים נמחקים בסוף כל העלאה.

   בשרת שכבר פועל צריך לעדכן ב-nginx את בלוק ה-`location` הראשון של ההקלטות ל-`deploy/nginx-tamheed.conf`: השורה מסתיימת ב-`audio(/youtube|/link)?$" {`, `client_max_body_size 0;` (בלי הגבלה), ו-`proxy_read_timeout 1900s;` עם `proxy_send_timeout 1900s;`. הביטוי חייב להיות במירכאות, כי בלעדיהן nginx עוצר עם `unknown directive`. אחר כך מריצים `sudo nginx -t && sudo systemctl reload nginx`. בלי זה העלאה גדולה נדחית והמרה ארוכה נקטעת. אם אתר חוסם את השרת (אינסטגרם ופייסבוק עושים את זה לעתים קרובות), האתר מציג הודעה ומבקש להוריד את הסרטון ולהעלות אותו כקובץ.
10. **פיתוח מקומי:** מריצים את השרת עם `IT_HOST=it.localhost` ו-`IT_SESSION_SECRET` כלשהו, ובתיקיית `apps/it` מריצים `npm start` (או `npm run it` מהשורש). פותחים `http://it.localhost:3002` (הדפדפן פותר את `*.localhost` למחשב המקומי). שרת הפיתוח מעביר את `/api` אל `http://localhost:5000` ומוסיף את שם המארח; לשם אחר קובעים `IT_DEV_HOST` (אותו ערך כמו `IT_HOST`), ולשרת אחר `IT_DEV_SERVER`.

## אתר האנשיד

אתר האנשיד (2026-11-27) יושב על אותו שרת ומזוהה לפי שם המארח (`nasheed.<domain>`). כל אחד קורא את האנשיד בלי כניסה. רק מי שיש לו לפחות אחת מההרשאות `nasheeds.create` (הוספה), `nasheeds.edit` (עריכה), `nasheeds.delete` (מחיקה לסל המחזור ושחזור) או `nasheeds.purge` (מחיקה לצמיתות) נכנס (מספר זהות וסיסמה של המערכת, בלי קוד במייל) כדי להוסיף, לערוך, למחוק ולבנות רשימה ל-PDF. האתר מבקש ממנועי החיפוש לא להציג אותו.

1. **DNS:** מוסיפים רשומת `A` בשם `nasheed` שמצביעה על כתובת ה-IP של השרת.
2. **nginx:** בהתקנה חדשה, הבלוק האחרון בקובץ `deploy/nginx-tamheed.conf` כבר נכלל בסעיף 6, וה-`sed` שם מחליף גם את `nasheed.example.org`. בשרת שכבר פועל לא מעתיקים את הקובץ מחדש: מוסיפים לסוף `/etc/nginx/sites-available/tamheed` רק את בלוק ה-`server` של האנשיד (עם שם הדומיין שלך), ואז מריצים `sudo nginx -t && sudo systemctl reload nginx`. אחר כך מפיקים תעודה:
   ```bash
   sudo certbot --nginx -d nasheed.<domain>
   ```
3. **קובץ ההגדרות** (`server/config/.env`):

   | משתנה | ערך בשרת |
   | --- | --- |
   | `NASHEED_HOST` | `nasheed.<domain>` |
   | `NASHEED_SESSION_SECRET` | מחרוזת ארוכה ואקראית חדשה (שונה מכל הסודות האחרים), מהפקודה הבאה |

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   בלי `NASHEED_HOST` אין אתר אנשיד בכלל. בלי הסוד הקריאה עובדת, אבל אף אחד לא יכול להיכנס.
4. **הפעלה מחדש עם הערכים החדשים:**
   ```bash
   bash deploy/update.sh
   pm2 restart tamheed --update-env
   ```
5. **מתן הגישה:** במערכת, בדף ההרשאות של המשתמש, בקבוצה «الأناشيد», מסמנים את מה שהוא צריך: «إضافة أنشودة», «تعديل أنشودة», «حذف أنشودة إلى سلة المحذوفات» (כולל שחזור), «حذف نهائي من سلة المحذوفات». ההרשאות ניתנות לאדם מסוים בלבד, לא לתפקיד.
6. **בדיקה:**
   ```bash
   curl -sI https://nasheed.<domain>
   ```
   מצפים ל-`200` עם הכותרת `X-Robots-Tag: noindex`. הכתובת `/api/nasheed/public` בדומיין הראשי חייבת להחזיר `404`.
7. **אנשודה שנמחקה:** אחרי מחיקה יש «تراجع» למשך 8 שניות. אחרי זה משחזרים אותה מ«سلة المحذوفات» של אתר האנשיד עצמו (`/trash`, הקישור בדף הראשי, 30 יום), עם אותה הרשאה. האנשיד לא מופיעים יותר בסל של המערכת הראשית (2026-11-30).
8. **חיבור וטיוטות (2026-12-03):** הכניסה לאתר האנשיד לא נגמרת כל עוד משתמשים בה: העוגייה תקפה לשנה ומתחדשת בבקשה הראשונה בכל יום. נעילה, הוצאת ההרשאה או החלפת סיסמה עדיין מנתקות מיד. מה שמקלידים ב«إضافة أنشودة» או ב«تعديل أنشودة» נשמר במכשיר תוך כדי הקלדה, וחוזר אחרי ניתוק, רענון או סגירת הלשונית. «خروج» מוחק אותו.
9. **הקלטות (2026-12-03):** לכל אנשודה אפשר לצרף הקלטה אחת (MP3) (מי שיש לו `nasheeds.edit`, במסך העריכה). הקבצים נשמרים כקבצים פרטיים ב-Google Drive של העמותה, בתיקייה `Tamheed-Anasheed/audio`, ולכן Google Drive חייב להיות מחובר (כמו לעמוד הקבצים). הם לא נכללים בגיבוי של MongoDB, אלא נשמרים ב-Drive. אפשר לשנות ב-`server/config/.env`:

   | משתנה | ברירת מחדל |
   | --- | --- |
   | `NASHEED_AUDIO_FOLDER` | `Tamheed-Anasheed/audio` |

   בשרת שכבר פועל מוסיפים לבלוק ה-`server` של האנשיד ב-`/etc/nginx/sites-available/tamheed` את שני בלוקי ה-`location` של ההקלטות מ-`deploy/nginx-tamheed.conf` (בלעדיהם העלאה של יותר מ-1MB נכשלת), ומריצים `sudo nginx -t && sudo systemctl reload nginx`.

   **הקלטה מקישור YouTube (2026-12-04):** במסך העריכה אפשר גם להדביק קישור לסרטון YouTube וללחוץ «تحويل من YouTube». השרת לוקח את הקול של הסרטון, הופך אותו ל-MP3 (עד 20 דקות) ושומר אותו כמו קובץ שהועלה. צריך שני דברים בשרת:

   - `ffmpeg`, פעם אחת, כ-root: `sudo apt install -y ffmpeg`.
   - `yt-dlp`: `deploy/update.sh` מוריד אותו ל-`server/bin/yt-dlp` ומעדכן אותו בכל עדכון, כי YouTube משתנה לעתים קרובות. כישלון שם לא עוצר את העדכון, רק מדפיס `WARNING`. אפשר להצביע על קובץ אחר עם `YTDLP_PATH` ב-`server/config/.env`.

   בשרת שכבר פועל צריך גם לעדכן ב-nginx את השורה `location ~ ^/api/nasheed/[0-9a-fA-F]{24}/audio$ {` לשורה מ-`deploy/nginx-tamheed.conf`, שמסתיימת ב-`audio(/youtube)?$" {`. הביטוי חייב להיות במירכאות, כי בלעדיהן nginx עוצר עם `unknown directive`. אחר כך מריצים `sudo nginx -t && sudo systemctl reload nginx`. בלי זה המרה של יותר מדקה נקטעת. אם YouTube חוסם את השרת, האתר מציג הודעה ומבקש להעלות קובץ במקום, וההעלאה ממשיכה לעבוד.
10. **פיתוח מקומי:** מריצים את השרת עם `NASHEED_HOST=nasheed.localhost` ו-`NASHEED_SESSION_SECRET` כלשהו, ומהשורש `npm run nasheed`. פותחים `http://nasheed.localhost:3003`.

## 6א. כותרת `X-Forwarded-Host` (חובה, גם בשרת שכבר פועל)

בדיקות המארח של אתר ה-IT ושל אתר הספורט קוראות את שם המארח שמגיע מ-nginx. בלי השורה הבאה לקוח יכול לשלוח `X-Forwarded-Host` משלו ולעקוף אותן. הקובץ `deploy/nginx-tamheed.conf` כבר כולל אותה בכל בלוק `location`. בהתקנה חדשה אין מה לעשות.

בשרת שכבר פועל לא מעתיקים את הקובץ מעל `/etc/nginx/sites-available/tamheed` (certbot שינה אותו). פותחים אותו ומוסיפים את השורה הבאה בכל בלוק `location` שמכיל `proxy_pass`, מיד אחרי השורה `proxy_set_header Host $host;`, בכל בלוקי ה-`server` (הראשי, `sport.` ו-`it.`):

```nginx
proxy_set_header X-Forwarded-Host $host;
```

אחר כך:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

בדיקה (חייבת להדפיס `404`):

```bash
curl -s -o /dev/null -w "%{http_code}" https://<domain>/api/it/me -H "X-Forwarded-Host: it.<domain>"
```

## 7. בדיקה אחרי ההעלאה

1. נכנסים ל-`https://הדומיין-שלך` עם חשבון מערכת, ומחליפים סיסמה.
2. בודקים כניסה עם מנהל, מדריך ועוזר: כל אחד רואה רק את מה שמותר לו.
3. מחברים את Google Drive באתר ה-IT, תחת «التخزين» (בחשבון המערכת), ומעלים קובץ קטן.
4. ממלאים "שכחתי סיסמה", ובודקים שהמייל הגיע.
5. מריצים את המסע המודרך עד הסוף. בלשונית Network ב-DevTools בודקים שלא נשלחה אף שמירה חוץ מ-`/api/tours`.
6. מייצאים דוח ל-PDF.

## עדכונים בהמשך

אחרי כל push:

```bash
cd /var/www/tamheed && bash deploy/update.sh
```

העדכון רץ רק בלילה, בין 20:00 ל-08:00 שעון ישראל, כי השרת נעצר לכמה שניות בזמן ההפעלה מחדש. ביום הסקריפט עוצר לפני שהוא נוגע במשהו. לתיקון דחוף ביום מריצים: `ALLOW_DAY_UPDATE=yes bash deploy/update.sh`.

אחרי המעבר למשתמש `tamheed` (סעיף "משתמש נפרד למערכת" למטה) אפשר להמשיך להריץ את אותה פקודה כ-root. `update.sh` רואה שהתיקייה שייכת ל-`tamheed` ומריץ את כל העדכון בשמו. משתמש אחר (לא root ולא `tamheed`) נעצר עם הודעה איך להריץ. לפני המעבר שום דבר לא משתנה, חוץ מהערה שהעדכון רץ כ-root.

האתרים נבנים בלי קובצי מפה (`GENERATE_SOURCEMAP=false`): שום דבר בשרת לא קורא אותם, הם היו רוב תיקיית ה-build (ב-System כ-6 מתוך 8.7MB), ובלעדיהם האתרים לא מגישים את קוד המקור שלהם.

בסוף הבנייה, `update.sh` מוחק את `node_modules` של ארבעת האתרים (`apps/system`, `apps/sport`, `apps/it`, `apps/nasheed`). הם נחוצים רק לבנייה, והעדכון הבא מתקין אותם מחדש בכל מקרה. כך נחסכים כ-1–1.5GB בדיסק. אחר כך הוא מוחק תיקיות `build.new` ו-`build.old` שנשארו מעדכון שנעצר, ומנקה את ה-cache של npm (`npm cache clean --force`; העדכון הבא מוריד את החבילות מחדש, וכישלון בניקוי לא עוצר את העדכון). החבילות של השרת (`server/node_modules`) נשארות.

### מקום בדיסק

- לוגים של pm2: `pm2 install pm2-logrotate`, ואחריו `pm2 set pm2-logrotate:max_size 10M`, `pm2 set pm2-logrotate:retain 7` ו-`pm2 set pm2-logrotate:compress true`. כך הלוגים מתחלפים כל לילה או כשהם מגיעים ל-10MB, ונשמרים רק 7 האחרונים.
- ה-cache של npm (`~/.npm`) מתנקה בסוף כל עדכון. ידנית: `npm cache clean --force`.
- קבצי התקנה של apt: `apt clean`. יומן המערכת: `journalctl --vacuum-size=100M`.
- בדיקה מה תופס מקום: `df -h /` ו-`du -xh / --max-depth=2 2>/dev/null | sort -h | tail -20`.

## תמונות שחקן (חיתוך מהרקע)

כשתלמיד עם תמונה מתווסף כשחקן כדורגל, השרת חותך אותו מהרקע ושומר "תמונת שחקן" שקופה ב-MongoDB (האוסף `SportPlayerPhotos`). כשמוחקים את השחקן או את התמונה, תמונת השחקן נמחקת. תלמיד בלי תמונה מקבל קלף בלי תמונה, כמו קודם.

- **הכלי:** המודל MODNet (רישיון Apache-2.0, כ-26MB) רץ על המעבד של השרת, בערך שנייה לתמונה, תמונה אחת בכל פעם. התמונות לא נשלחות לשום שירות חיצוני.
- **ההורדה:** `deploy/update.sh` מוריד את המודל פעם אחת ל-`server/models/modnet.onnx` ובודק את טביעת ה-SHA-256 שלו. בעדכונים הבאים הוא רואה שהקובץ קיים ולא מוריד שוב.
- **שחקנים קיימים:** שחקנים שנוספו לפני העדכון מקבלים תמונת שחקן ברקע, בפעם הראשונה שפותחים את רשימת השחקנים או שהתלמיד נכנס לאתר הספורט.
- **בלי המודל:** אם ההורדה נכשלה, האתר ממשיך לעבוד ומציג את התמונה הרגילה, וב-`pm2 logs tamheed` מופיעה פעם אחת השורה `portrait model missing`. אפשר להוריד שוב:
- **בעדכון:** אם ההורדה נכשלת, `deploy/update.sh` נעצר ומודיע על כך, כמו בכל שלב אחר. כשהמודל כבר קיים, אין הורדה.

```bash
cd /var/www/tamheed && node server/scripts/fetchPortraitModel.js && pm2 reload tamheed
```

## אפליקציות והתראות

שני האתרים (המערכת ואתר הספורט) מותקנים כאפליקציה, ועובדים גם כשאין אינטרנט בחלק מהמסכים.

### 1. הפעלת התראות בטלפון (מתוך המערכת)

מי שיש לו הרשאת ניהול הרשאות (`permissions.manage`) נכנס ל**הפרופיל** ומסמן «إشعارات الهاتف في النظام كله».
- בהפעלה הראשונה השרת יוצר בעצמו את מפתחות ה-VAPID ושומר אותם במסד הנתונים (אוסף `PushSettings`). אין צורך לערוך את `.env` ואין צורך להפעיל מחדש.
- כיבוי עוצר את כל ההתראות (לצוות ולשחקנים), וכפתור ההפעלה נעלם מהטלפונים. המפתחות נשמרים, ולכן אחרי הפעלה מחדש הטלפונים שכבר הופעלו ממשיכים לקבל התראות.
- אחרי ההפעלה כל משתמש מסמן «إشعارات الهاتف على هذا الجهاز» בפרופיל שלו, וכל שחקן לוחץ «فعّل الإشعارات» באתר הספורט.

### 2. (לא חובה) מפתחות בקובץ ההגדרות

מי שמעדיף להחזיק את המפתחות בקובץ ולא במסד: מריצים `npx web-push generate-vapid-keys` מתוך `server`, ומוסיפים ל-`server/config/.env` את `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` ו-`VAPID_SUBJECT` (`mailto:` או כתובת `https://`). אחר כך מריצים `pm2 restart tamheed --update-env`. מפתחות בקובץ גוברים על אלה שבמסד, והמתג במערכת עדיין מפעיל ומכבה. המפתחות האלה הם סודות: אף פעם לא ב-git ולא ב-`.env.example`.

**שימו לב:** מעבר ממפתחות במסד למפתחות בקובץ (או להפך) מנתק את הטלפונים שכבר הופעלו, וכל אחד צריך להפעיל שוב.

### 3. HTTPS

התראות והתקנת האפליקציה דורשות HTTPS. זה כבר פועל לפי סעיף 6, ואין צורך בשינוי.

### 4. התקנה בטלפון

- **Android:** נכנסים לאתר ולוחצים על הכפתור «تثبيت التطبيق».
- **iPhone:** פותחים את האתר ב-Safari, לוחצים על שיתוף (Share) ואז על «הוסף למסך הבית» (Add to Home Screen). התראות ב-iPhone דורשות iOS 16.4 ומעלה, ועובדות רק מהאפליקציה שהותקנה, לא מלשונית Safari.

### 5. הפעלת התראות

- **צוות:** בעמוד הפרופיל, בקטע «إشعارات الهاتف», מדליקים את ההתראות.
- **תלמידים (אתר הספורט):** לוחצים על הכפתור «فعّل التذكير بالتدريبات».

## מסך תצוגה בטלוויזיה

טלוויזיה על הקיר שמציגה לבד את «برنامج الأسبوع» (שם השיעור, שעה, חדר ושם המדריך), בלי מחשב ובלי התחברות. אי אפשר לעבור ממנה למסך אחר במערכת.

### 1. יצירת מסך ורישום הקישור

1. ב-IT נותנים למנהל את ההרשאה «إدارة شاشات العرض» (`displays.manage`). אף תפקיד לא מקבל אותה אוטומטית.
2. במערכת: «البرنامج» ← לשונית «شاشات العرض» ← «إضافة شاشة». בוחרים שם (למשל «المدخل الرئيسي») וצורת תצוגה:
   - «كل الأسبوع»: כל השבוע במבט אחד.
   - «اليوم بالتفصيل»: היום בגדול, ושאר השבוע בצד.
   - «يومًا بعد يوم»: יום אחד בכל פעם, ומתחלף לבד כל 15 שניות.
3. מופיע קישור בצורה `https://<הדומיין>/display#...`. **הוא מוצג פעם אחת בלבד.** מעתיקים אותו מיד ושומרים במקום בטוח. מי שיש לו את הקישור רואה רק את תוכנית השבוע.
4. אפשר להחליף את צורת התצוגה מתוך המערכת בכל רגע. הטלוויזיה מתעדכנת לבד תוך דקה, ואין צורך לגשת אליה.
5. אם הקישור אבד או דלף, לוחצים «رابط جديد». הקישור הישן מפסיק לעבוד מיד, ומכניסים את החדש באפליקציה שעל הטלוויזיה. מחיקת מסך מבטלת גם את הקישור שלו.

### 2. הציוד המומלץ

- **טלוויזיה + מקל Google TV / Android TV** (למשל Chromecast with Google TV או Xiaomi TV Stick) עם האפליקציה **Fully Kiosk Browser** (רישיון PLUS בתשלום חד-פעמי נמוך, לכל מכשיר).
  - Start URL: הקישור של המסך.
  - מפעילים: Start on Boot, Keep Screen On, Reload on network reconnect / on error, ו-Kiosk Mode עם PIN ליציאה.
  - מומלץ גם רענון אוטומטי פעם ביום בלילה (Auto Reload), כדי שהמסך יקבל גרסאות חדשות של המערכת.
  - את השלט מחביאים, או נועלים את מקשי הבית והחזרה בהגדרות ה-Kiosk.
- **חלופה:** מסך שילוט מקצועי (Samsung Smart Signage, LG webOS Signage) עם URL Launcher מובנה. מכניסים את הקישור ומגדירים הפעלה אוטומטית.
- **לא מומלץ:** הדפדפן המובנה של הטלוויזיה. הוא לא נשאר במסך מלא, לא נפתח לבד אחרי כיבוי, ואי אפשר לנעול אותו.
- **גרסת דפדפן מינימלית:** הדף דורש מנוע Chromium בגרסה 85 ומעלה. במקל Android TV מעדכנים את «Android System WebView» מ-Google Play. במסך שילוט בודקים לפני הקנייה שהדפדפן המובנה הוא Chromium 85 ומעלה. למשל LG webOS 6 (Chromium 79) ישן מדי, ובו המסך יישאר ריק.
- **לפני שסומכים על המסך:** פותחים את הקישור פעם אחת על המכשיר עצמו ובודקים שהתוכנית מופיעה. אחר כך מנתקים את האינטרנט, מכבים ומדליקים, ובודקים שהתוכנית האחרונה עדיין מוצגת.

### 3. מה קורה כשהאינטרנט נופל

המסך ממשיך להציג את התוכנית האחרונה שקיבל, גם אחרי כיבוי והדלקה של הטלוויזיה. אחרי 5 דקות בלי עדכון מופיעה בפינה הערה קטנה «آخر تحديث» עם התאריך והשעה של העדכון האחרון. עותק שישן מ-7 ימים לא מוצג, ועותק של מסך אחר לא מוצג לעולם. אם הקישור בוטל, המסך מציג «رابط هذه الشاشة لم يعد صالحًا…» ומוחק את העותק ששמר.

## MongoDB על השרת

בסיס הנתונים יושב על השרת עצמו במקום ב-Atlas, וכל פנייה אליו לוקחת פחות מאלפית שנייה במקום כ-220ms (Atlas החינמי באורגון). מסד הנתונים מקשיב רק לשרת עצמו (`127.0.0.1`), נדרשת סיסמה, ופורט 27017 נשאר סגור מבחוץ.

> הסיסמאות שיוצרים כאן נכנסות רק ל-`server/config/.env` בשרת. לא שומרים אותן בתיקייה הזו ולא שולחים אותן לאף אחד.

### 0. בדיקה מוקדמת: המעבד ומערכת ההפעלה

MongoDB 5 ומעלה דורש מעבד עם AVX:

```bash
grep -c avx /proc/cpuinfo
```

אם מודפס `0`, אי אפשר להתקין גרסה נתמכת, ועוצרים כאן (נשארים עם Atlas). אם מודפס מספר גדול מ-0, ממשיכים.

```bash
lsb_release -cs
```

צריך להופיע `jammy` (22.04) או `noble` (24.04).

### 1. זיכרון Swap (פעם אחת)

בשרת עם 2GB, ה-Swap מגן על MongoDB ועל בניית האתר מפני חוסר זיכרון.

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

### 2. התקנת MongoDB 8.0

```bash
sudo apt-get install -y gnupg curl
curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | sudo gpg -o /usr/share/keyrings/mongodb-server-8.0.gpg --dearmor
echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu $(lsb_release -cs)/mongodb-org/8.0 multiverse" | sudo tee /etc/apt/sources.list.d/mongodb-org-8.0.list
sudo apt-get update
sudo apt-get install -y mongodb-org
```

החבילה כוללת גם את `mongosh`, `mongodump` ו-`mongorestore`.

### 3. הגדרות: זיכרון מוגבל והאזנה מקומית בלבד

```bash
sudo nano /etc/mongod.conf
```

בודקים שהחלקים האלה נראים כך (ההזחה ברווחים, לא בטאב):

```yaml
storage:
  dbPath: /var/lib/mongodb
  wiredTiger:
    engineConfig:
      cacheSizeGB: 0.25

net:
  port: 27017
  bindIp: 127.0.0.1
```

מפעילים:

```bash
sudo systemctl enable --now mongod
sudo systemctl status mongod --no-pager
```

### 4. משתמשים וסיסמאות

מייצרים שתי סיסמאות אקראיות, אחת למנהל ואחת לאפליקציה, ומעתיקים כל אחת למקום בטוח רק לרגע:

```bash
openssl rand -hex 24
openssl rand -hex 24
```

נכנסים ל-`mongosh` (עדיין בלי סיסמה, כי ההרשאות עוד לא הופעלו):

```bash
mongosh
```

ויוצרים את שני המשתמשים. מחליפים את `<...>` בסיסמאות שיצרת:

```js
use admin
db.createUser({ user: "admin", pwd: "<סיסמת המנהל>", roles: ["root"] })
use tamheed_db
db.createUser({ user: "tamheed", pwd: "<סיסמת האפליקציה>", roles: [{ role: "readWrite", db: "tamheed_db" }] })
exit
```

מפעילים את דרישת הסיסמה. ב-`/etc/mongod.conf` מוסיפים:

```yaml
security:
  authorization: enabled
```

ומפעילים מחדש:

```bash
sudo systemctl restart mongod
```

### 5. העברת הנתונים מ-Atlas (בלילה, כ-10 דקות של השבתה)

**לפני הכול: שם המסד.** המדריך מניח `tamheed_db`. בודקים מה המערכת באמת משתמשת בו (הסקריפט קורא את `.env` כמו המערכת עצמה):

```bash
cd /var/www/tamheed && bash deploy/env-get.sh DB_NAME
```

אם מודפסת שורה ריקה, או `tamheed_db`, ממשיכים כמו שכתוב. אם מודפס שם אחר, משתמשים בשם הזה בכל מקום שכתוב בו `tamheed_db` (גם במשתמש מסעיף 4 ובשורת `MONGO_URI`).

**שם אחד לכל הנתונים (2026-11-18).** עד עכשיו חלק מהנתונים (צוות, תלמידים, תוכניות, נוכחות, דוחות, קישורי חתימה) נכתבו תמיד ל-`tamheed_db`, גם כש-`DB_NAME` היה שם אחר, והגיבוי (שמגבה את `DB_NAME`) פספס אותם. עכשיו הכול נכתב ל-`DB_NAME`. אם `DB_NAME` הוא שם אחר והצוות עדיין נמצא רק ב-`tamheed_db`, השרת לא עולה וכותב ביומן איך להעביר את הנתונים (`mongodump` ו-`mongorestore` עם `--nsFrom`/`--nsTo`), או לקבוע `DB_NAME=tamheed_db`. כש-`DB_NAME` ריק או `tamheed_db`, שום דבר לא משתנה.

**א. עוצרים את המערכת**, כדי שאף שמירה לא תלך לאיבוד באמצע:

```bash
pm2 stop tamheed
```

**ב. מעתיקים מ-Atlas** (קריאה בלבד: ב-Atlas שום דבר לא משתנה). הכתובת נלקחת מה-`.env` לקובץ הגדרות פרטי, כך שהסיסמה לא מופיעה במסך ולא ברשימת התהליכים:

```bash
cd /var/www/tamheed
umask 077
bash deploy/env-get.sh --mongo-config > /root/atlas-dump.yaml
mongodump --config=/root/atlas-dump.yaml --db=tamheed_db --gzip --archive=/root/atlas-tamheed.archive.gz
rm /root/atlas-dump.yaml
ls -lh /root/atlas-tamheed.archive.gz
```

**ג. משחזרים ל-MongoDB המקומי** (עם משתמש המנהל):

```bash
mongorestore --uri="mongodb://admin@127.0.0.1:27017/?authSource=admin" --gzip --archive=/root/atlas-tamheed.archive.gz
```

הפקודה מבקשת את סיסמת המנהל.

**ד. בודקים שהכול עבר.** סופרים מסמכים בכל אוסף, פה ושם:

```bash
mongosh "mongodb://admin@127.0.0.1:27017/tamheed_db?authSource=admin" --quiet --eval 'db.getCollectionNames().sort().forEach(c => print(c, db.getCollection(c).countDocuments()))'
```

**ה. מעבירים את המערכת למסד המקומי.** ב-`server/config/.env` משנים את השורה `MONGO_URI` (שומרים את הישנה בהערה, למקרה שצריך לחזור):

```
# MONGO_URI=mongodb+srv://...   (Atlas, ישן)
MONGO_URI=mongodb://tamheed:<סיסמת האפליקציה>@127.0.0.1:27017/tamheed_db?authSource=tamheed_db
```

**ו. מפעילים ובודקים:**

```bash
pm2 restart tamheed --update-env
pm2 logs tamheed --lines 30
cd /var/www/tamheed/server && node scripts/perfCheck.js
```

מצפים ל-`one database round trip` של פחות מ-5ms. אחר כך נכנסים למערכת ולאתר הספורט ובודקים שהכול נראה כרגיל.

**חזרה ל-Atlas, אם משהו לא עובד:** מחזירים את שורת `MONGO_URI` הישנה ומריצים `pm2 restart tamheed --update-env`. מה שנשמר במסד המקומי בינתיים לא יעבור אוטומטית ל-Atlas.

את ה-Cluster ב-Atlas משאירים לפחות שבוע כגיבוי נוסף, ולא שומרים בו כלום חדש.

### 6. גיבוי לילי

```bash
sudo crontab -e
```

מוסיפים שורה (כל לילה ב-02:30, נשמרים 14 ימים ב-`/var/backups/tamheed`). כדי שהגיבוי יהיה עקבי, הסקריפט עוצר את המערכת לכמה שניות בזמן ההעתקה ומפעיל אותה מחדש בכל מקרה, גם אם הגיבוי נכשל. מערכת שכבר הייתה עצורה (תחזוקה) נשארת עצורה. אם הוא לא מוצא את `tamheed` ב-pm2, הוא לא מגבה ומדווח על שגיאה ביומן. לכן מריצים את ה-cron של אותו משתמש שמריץ את pm2 (כאן `root`):

```
30 2 * * * bash /var/www/tamheed/deploy/mongo-backup.sh >> /var/log/tamheed-backup.log 2>&1
```

אחרי המעבר למשתמש `tamheed`, ה-cron נשאר של root (כדי ש-`tamheed` לא יוכל לגעת בגיבויים). הסקריפט מוצא בעצמו את ה-pm2 של `tamheed` (`/home/tamheed/.pm2`), כך שאותה שורה ממשיכה לעבוד. אפשר גם לכתוב את זה במפורש:

```
30 2 * * * PM2_HOME=/home/tamheed/.pm2 bash /var/www/tamheed/deploy/mongo-backup.sh >> /var/log/tamheed-backup.log 2>&1
```

**עדכון וגיבוי לא רצים יחד (2026-11-18).** הגיבוי עוצר את המערכת בזמן ההעתקה, ועדכון מפעיל אותה מחדש. לכן שניהם לוקחים נעילה משותפת (`deploy/.maintenance.lock`, לא נשמר ב-git): עדכון שמתחיל בזמן גיבוי מחכה עד 30 דקות (ואם לא, נעצר לפני שהוא משנה משהו), וגיבוי שמתחיל בזמן עדכון מחכה עד שעה (ואם לא, לא מגבה ומדווח). אפשר לשנות את זמני ההמתנה ב-`MAINT_WAIT_SEC`.

**מה עוד הגיבוי עושה (2026-11-16):**

- הגיבוי הראשון בכל חודש נשמר גם ב-`/var/backups/tamheed/monthly`, למשך שנה.
- כל גיבוי מוצפן ומועתק לתיקייה פרטית בשם «النسخ الاحتياطية» ב-Google Drive של העמותה. ב-Drive נשמרים 7 עותקים יומיים ו-12 חודשיים. לשם כך צריך:
  1. שחשבון Drive יהיה מחובר באתר ה-IT («التخزين»).
  2. מפתח הצפנה בקובץ ההגדרות. מייצרים אותו פעם אחת עם `openssl rand -hex 32` ומוסיפים ל-`server/config/.env` את השורה `BACKUP_ENC_KEY_HEX=<המפתח>`. **שומרים עותק של המפתח מחוץ לשרת** (במסמך החירום, לא במאגר). בלי המפתח אי אפשר לקרוא את העותקים שב-Drive.
- תוצאת כל ריצה (גיבוי ועותק ב-Drive) מופיעה באתר ה-IT, בכרטיס «حالة الخادم» בהגדרות. כשמשהו נכשל, או לא רץ יותר מ-36 שעות, מופיעה התראה אדומה בכל מסך באתר ה-IT. באותו כרטיס מופיע גם המקום הפנוי בדיסק (נבדק כל שעה, התראה מתחת ל-15%).
- `OFFSITE=no` מגבה רק על השרת.

**בדיקת שחזור שבועית.** פעם בשבוע הגיבוי האחרון משוחזר למסד נתונים זמני ונפרד (`tamheed_restore_check`), נבדק שחשבונות הצוות חזרו, והמסד הזמני נמחק. המסד האמיתי לא נוגעים בו. פעם אחת נותנים למשתמש של האפליקציה הרשאה על המסד הזמני (עם משתמש המנהל של סעיף 4):

```bash
mongosh "mongodb://admin@127.0.0.1:27017/admin" --eval 'db.getSiblingDB("tamheed_db").grantRolesToUser("tamheed", [{ role: "readWrite", db: "tamheed_restore_check" }])'
```

ומוסיפים ל-cron של root (כל יום ראשון ב-03:30):

```
30 3 * * 0 cd /var/www/tamheed && node server/scripts/restoreCheck.js >> /var/log/tamheed-backup.log 2>&1
```

**שחזור מעותק שב-Drive** (כשהשרת אבד): מורידים את הקובץ `.enc` מהתיקייה «النسخ الاحتياطية», ובשרת החדש (אחרי התקנת הקוד וקובץ ההגדרות עם אותו `BACKUP_ENC_KEY_HEX`):

```bash
node server/scripts/backupOffsite.js decrypt tamheed-<...>.archive.gz.enc /tmp/restore.archive.gz
```

ואז משחזרים את `/tmp/restore.archive.gz` כמו בפקודת השחזור שלמטה.

בדיקה מיידית:

```bash
bash /var/www/tamheed/deploy/mongo-backup.sh
ls -lh /var/backups/tamheed
```

> אפשר גם להוריד עותק למחשב שלך (מהמחשב, לא מהשרת):
> ```bash
> scp root@system.tamheed-ramla.org:/var/backups/tamheed/tamheed-*.archive.gz .
> ```

שחזור של גיבוי (מוחק את מה שיש במסד ומחליף בגיבוי). קודם עוצרים את המערכת, כדי שאף שמירה לא תיכנס באמצע, ומפעילים אותה רק אחרי שבודקים:

```bash
pm2 stop tamheed
mongorestore --uri="mongodb://admin@127.0.0.1:27017/?authSource=admin" --gzip --archive=/var/backups/tamheed/<שם הקובץ> --nsInclude='tamheed_db.*' --drop
mongosh "mongodb://admin@127.0.0.1:27017/tamheed_db?authSource=admin" --quiet --eval 'db.getCollectionNames().sort().forEach(c => print(c, db.getCollection(c).countDocuments()))'
pm2 start tamheed
```

## משתמש נפרד למערכת (במקום root)

עד 2026-11 המערכת רצה ב-pm2 של root. כך, חור עתידי במערכת היה נותן גישה לכל השרת: למפתחות שב-`.env`, לגיבויים ולהתקנת תוכנות. מעבירים אותה למשתמש מוגבל בשם `tamheed`. אתה ממשיך להתחבר לשרת כ-root כרגיל. Mongo כבר רץ כ-`mongodb` ולא נוגעים בו. עושים את זה בלילה, והמערכת למטה כמה דקות (משלב 3 עד שלב 5).

0. בדיקות: `ps -o user= -p $(pgrep -f "server.js" | head -1)` (צריך לצאת `root`), `ps -o user= -C mongod` (צריך לצאת `mongodb`), `pm2 ls` (רק `tamheed` ו-`pm2-logrotate`), ו-`git remote -v` בתיקיית הפרויקט (כתובת `https://`; אם היא `git@`, צריך קודם לתת ל-`tamheed` גישה ל-GitHub).
1. גיבוי: `bash /var/www/tamheed/deploy/mongo-backup.sh`
2. יצירת המשתמש (בלי סיסמה, אי אפשר להתחבר איתו מבחוץ):
   ```bash
   useradd -m -s /bin/bash tamheed
   sudo -iu tamheed bash -c 'node -v && pm2 -v'
   ```
3. עצירה אצל root: `pm2 delete tamheed && pm2 save --force && pm2 unstartup systemd`
4. העברת התיקייה:
   ```bash
   chown -R tamheed:tamheed /var/www/tamheed
   chmod 600 /var/www/tamheed/server/config/.env
   ```
5. הפעלה אצל `tamheed`:
   ```bash
   sudo -iu tamheed bash -c 'cd /var/www/tamheed && pm2 start deploy/ecosystem.config.js && pm2 save'
   sudo -iu tamheed pm2 install pm2-logrotate
   env PATH=$PATH:/usr/bin pm2 startup systemd -u tamheed --hp /home/tamheed
   ```
6. בדיקה: `ps -o user= -p $(pgrep -f "server.js" | head -1)` מדפיס `tamheed`, והאתר עובד.
7. הגיבוי הלילי: מחליפים את שורת ה-cron של root בשורה עם `PM2_HOME=/home/tamheed/.pm2` (סעיף "גיבוי לילי" למעלה), ומריצים אותה פעם אחת ביד.
8. רק אחרי ששלבים 6–7 עברו: `pm2 uninstall pm2-logrotate && pm2 kill` (ה-pm2 של root כבר לא צריך).

עדכונים: ממשיכים עם `cd /var/www/tamheed && bash deploy/update.sh`, והסקריפט עובר ל-`tamheed` לבד.

חזרה למצב הקודם, אם משהו נשבר:

```bash
sudo -iu tamheed pm2 kill; chown -R root:root /var/www/tamheed; cd /var/www/tamheed && pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup
```

ומחזירים את שורת ה-cron בלי `PM2_HOME=...`.

## הגנה על השרת עצמו (2026-11-16)

שני דברים שמריצים פעם אחת כ-root. הכניסה שלך לשרת לא משתנה.

**1. חסימת מי שמנחש סיסמאות (fail2ban).** רובוטים מנסים לנחש את הסיסמה של root כל הזמן. fail2ban חוסם לשעה כתובת שטעתה 5 פעמים בתוך 10 דקות:

```bash
apt install -y fail2ban
printf '[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
' > /etc/fail2ban/jail.local
systemctl enable --now fail2ban
fail2ban-client status sshd
```

אם נחסמת בעצמך, נכנסים דרך המסוף של Kamatera ומריצים `fail2ban-client set sshd unbanip <הכתובת שלך>`.

**2. עדכוני אבטחה אוטומטיים ל-Ubuntu.** קודם בודקים אם הם כבר פועלים:

```bash
systemctl is-enabled unattended-upgrades; cat /etc/apt/apt.conf.d/20auto-upgrades
```

אם לא (או שהשורות לא מסתיימות ב-`"1"`):

```bash
apt install -y unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades
```

מותקנים רק תיקוני אבטחה. עדכונים גדולים (גרסה חדשה של Ubuntu, Node או MongoDB) נשארים ידניים.

## אם משהו לא עובד

| תסמין | מה לבדוק |
| --- | --- |
| 502 Bad Gateway | `pm2 logs tamheed`: השרת נפל או לא עלה |
| אין התראות בטלפון | שהמתג «إشعارات الهاتف في النظام كله» בפרופיל של מנהל מסומן, שהמשתמש הפעיל את הטלפון שלו, וב-iPhone שהאתר נפתח מהמסך הראשי |
| `querySrv ECONNREFUSED` / אין חיבור ל-DB | ה-IP של השרת לא נמצא ב-Network Access של Atlas |
| ההתראות החיות לא מגיעות | שהבלוק `live/stream` קיים בקובץ ה-nginx |
| אתר הספורט לא מתעדכן מיד | ש-nginx לא מאגר (`proxy_buffering off`) את `/api/sport-portal/live`, כמו בשאר הזרמים החיים: הבלוק קיים בקובץ ה-nginx |
| חיבור Drive נכשל | `GOOGLE_REDIRECT_URI` זהה בדיוק בקובץ `.env` וב-Google Console |
| אף אחד לא מצליח להיכנס אחרי ההעלאה | `PASSWORD_ENC_KEY_HEX` לא זהה לערך הישן |
| `MongoServerError: Authentication failed` | הסיסמה או `authSource` בשורת `MONGO_URI` לא תואמים למשתמש שנוצר במסד |
| `connect ECONNREFUSED 127.0.0.1:27017` | MongoDB לא רץ: `sudo systemctl status mongod` ו-`sudo journalctl -u mongod -n 50` |
| אין תמונות שחקן בקלף | `ls -la server/models/modnet.onnx` (כ-26MB). אם חסר: `node server/scripts/fetchPortraitModel.js`. אם `npm ci` נכשל על `sharp` או `onnxruntime-node`, השרת צריך Linux x64 או arm64 ו-Node 20.9 ומעלה (`node -v`) |
| `mongod` לא עולה אחרי ההתקנה | המעבד בלי AVX (סעיף 0), או טעות הזחה ב-`/etc/mongod.conf` |
