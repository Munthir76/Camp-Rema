/*
  إعدادات Firebase لمشروع المخيم (M5em)
  هذه القيم ليست سرية، الحماية تأتي من كلمة المرور وقواعد Firestore.
  SHARED_EMAIL: البريد الثابت للمستخدم المشترك في Authentication، ولا يظهر في الواجهة.
*/
window.CAMP_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBVWwsLVasl5wVKCrwcyWXF0JSK8ykXD2M',
  authDomain: 'm5em-65a9d.firebaseapp.com',
  projectId: 'm5em-65a9d',
  storageBucket: 'm5em-65a9d.firebasestorage.app',
  messagingSenderId: '1062591259524',
  appId: '1:1062591259524:web:ca2691e378a34db29b73d1'
};

// البريد الثابت للمستخدم المشترك (يجب أن يطابق البريد في firestore.rules)
window.CAMP_SHARED_EMAIL = 'camp@camp.example';
