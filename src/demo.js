// demo.js — fake patients used to seed a fresh install.
// Never put real patient data here; this is a training/demo dataset only.
import { mk, H } from './core.js';

export function demoPatients(){
  const n0 = Date.now();

  const d1 = mk({ bed: 'ICU-01', nurse: 'سارة', name: 'محمد ح.', age: 67, mrn: '100231', dx: 'التهاب رئوي حاد + فشل تنفسي', day: 3, code: 'Full Code', iso: 'عزل رذاذي', allergy: 'بنسلين (طفح)', falls: 1, press: 1, hist: 'ضغط، سكري نوع 2. تنبيب منذ يومين.', meds: 'إنسولين تسريب، هيبارين، فنتانيل', lines: 'CVC وداجي أيمن (ي2)، قسطرة بولية (ي3)، ETT', hr: 112, bp: 96, rr: 24, spo2: 92, temp: 38.6, vts: n0 - H, pain: 1, resp: 1, fluid: 1, labs: 'WBC 18، لاكتات 2.8، CRP مرتفع', tasks: '06:00 غازات دم\n08:00 مضاد حيوي\n10:00 أشعة صدر', call: 'SpO2<90، SBP<90، حرارة>39', pend: 1, wait: 1, note: 'العائلة تزور 4 مساءً' });
  const d2 = mk({ bed: 'ICU-02', nurse: 'سارة', name: 'فاطمة ك.', age: 54, mrn: '100245', dx: 'ما بعد جراحة بطن (يوم 1)', day: 1, code: 'DNR', allergy: 'لا يوجد', falls: 1, hist: 'استئصال قولون طارئ', meds: 'مورفين PCA', lines: 'خط وريدي محيطي، مصرف بطني', hr: 84, bp: 128, rr: 16, spo2: 97, temp: 37.1, vts: n0 - 5 * H, pain: 1, wound: 1, nutr: 1, tasks: '07:00 تغيير ضمادة\n09:00 تحريك مبكر', call: 'ألم>7، نزف من المصرف', edu: 1 });
  const d3 = mk({ bed: 'ICU-03', nurse: 'أحمد', name: 'خالد ر.', age: 41, mrn: '100260', dx: 'إصابة رأس مغلقة', day: 2, code: 'Full Code', allergy: 'لا يوجد', hist: 'حادث سير', meds: 'مانيتول، ليفيتيراسيتام', lines: 'خط وريدي ×2', hr: 78, bp: 122, rr: 14, spo2: 98, temp: 36.8, vts: n0 - H, neuro: 1, tasks: 'كل ساعة تقييم GCS\n08:00 CT رأس', call: 'انخفاض GCS ≥2، تشنج' });
  const p3 = mk({ bed: 'ICU-03', nurse: 'أحمد', prev: d3 });
  const p4 = mk({ bed: 'ICU-04', nurse: 'ليلى', name: 'نور ع.', age: 29, mrn: '100271', dx: 'DKA', day: 1, code: 'Full Code', allergy: '', hr: 98, bp: 104, rr: 22, spo2: 96, temp: 37.0, vts: n0 - H, fluid: 1, tasks: 'كل ساعة سكر الدم' });

  // Give ICU-01 a previous-shift snapshot so the "changed" highlighting is visible.
  d1.prev = Object.assign({}, d1, { spo2: 95, temp: 37.9, tasks: '06:00 غازات دم' });
  delete d1.prev.prev;

  return [d1, d2, p3, p4];
}
