import { PDFDocument, PDFName, decodePDFRawStream, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export async function render(template, f) {
  const doc = await PDFDocument.load(template);
  const page = doc.getPages()[0];
  // Reuse the original form's embedded DejaVu font, including Kazakh characters.
  const get = (obj, key) => obj.lookup(PDFName.of(key));
  const descendant = get(get(get(page.node.Resources(),'Font'),'DV'),'DescendantFonts').lookup(0);
  const data = decodePDFRawStream(get(get(descendant,'FontDescriptor'),'FontFile2')).decode();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(data,{subset:true});
  const chars = new Set(font.getCharacterSet());
  const scale = 1.35;
  function put(label, value, left, baseline, right, size=8.6, center=false) {
    const t = String(value || '').trim().replace(/\s+/g,' ');
    if(!t) return;
    if([...t].some(c=>!chars.has(c.codePointAt(0)))) throw Error(label+': замените неподдерживаемые символы');
    const w=(right-left)/scale;
    const actual=Math.min(size,(w-3)/font.widthOfTextAtSize(t,1));
    if(actual<5.8) throw Error(label+': текст слишком длинный для строки бланка');
    const y=page.getHeight()-baseline/scale;
    page.drawRectangle({x:left/scale,y:y-2.4,width:w,height:size+3,color:rgb(1,1,1)});
    page.drawText(t,{x:left/scale+(center?(w-font.widthOfTextAtSize(t,actual))/2:1),y,size:actual,font});
  }
  put('Номер',f.number,422,78,580,13);
  if(f.date){
    const [year,month,day]=f.date.split('-');
    const months='қаңтар ақпан наурыз сәуір мамыр маусым шілде тамыз қыркүйек қазан қараша желтоқсан'.split(' ');
    put('Дата','«'+day+'» '+months[Number(month)-1]+' '+year+' ж.',582,131,762,8.8,true);
    put('Дата',[day,month,year].join('.'),438,985,750);
  }
  put('Ученик',f.student,144,221,434);
  put('Группа',f.group,179,237,434);
  const money=n=>n===''?'':Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2}).replace(/\s/g,' ');
  put('Стоимость',money(f.price),480,221,554,8.6,true);
  put('Аттестация',money(f.exam),194,569,249,8.5,true);
  put('Представитель',f.parent,446,920,754);
  put('ИИН',f.iin,440,936,754);
  put('Адрес',f.address,482,952,754);
  put('Телефон',f.phone,472,968,754);
  return doc.save();
}
