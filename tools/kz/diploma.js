import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import regular from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf';
import bold from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf';
import serif from 'dejavu-fonts-ttf/ttf/DejaVuSerif-Bold.ttf';

export async function diploma(f){
 const doc=await PDFDocument.create();
 doc.registerFontkit(fontkit);
 const [r,b,s]=await Promise.all([regular,bold,serif].map(x=>doc.embedFont(x,{subset:true})));
 doc.setTitle('S7 Robotics • Диплом');doc.setAuthor('S7 Robotics');
 const W=841.89,H=595.28,p=doc.addPage([W,H]);
 const hex=c=>rgb(...c.match(/../g).map(v=>parseInt(v,16)/255));
 const ink=hex('0C2544'),blue=hex('117CA6'),sky=hex('54CCEE'),gold=hex('BC873E'),ivory=hex('FFFCF5'),muted=hex('4A6071'),light=hex('C8EEFA');
 function rect(x,y,w,h,color){p.drawRectangle({x,y:H-y-h,width:w,height:h,color})}
 function line(x,y,X,Y,color=gold,thickness=1){p.drawLine({start:{x,y:H-y},end:{x:X,y:H-Y},color,thickness})}
 function dot(x,y,size,color){p.drawCircle({x,y:H-y,size,color})}
 function text(t,x,y,size,font=r,color=ink,max=520){
  t=t.trim().replace(/\s+/g,' ');
  if(!t)return;
  const chars=new Set(font.getCharacterSet());
  if([...t].some(c=>!chars.has(c.codePointAt(0)))) throw Error('Қаріпте жоқ таңбаны алып тастаңыз');
  const z=Math.min(size,max/font.widthOfTextAtSize(t,1));
  if(z<Math.min(size,10))throw Error('Мәтінді қысқартыңыз');
  p.drawText(t,{x:x-font.widthOfTextAtSize(t,z)/2,y:H-y,size:z,font,color});
 }
 rect(0,0,W,H,ivory);rect(0,0,191,H,ink);rect(191,0,4,H,gold);
 for(const side of [1,-1]){
  const y=v=>side===1?v:H-v;
  for(let j=0;j<6;j++)for(const k of [-1,1]){
   let x=96+k*(9+j*15),t=66+j*19;
   line(x,y(0),x,y(t),blue,1.1);line(x,y(t),x-k*12,y(t+12),blue,1.1);
   dot(x-k*12,y(t+12),3,sky);dot(x-k*12,y(t+12),1.5,ink)
  }
  line(219,y(24),W-24,y(24),gold,.85);line(W-24,y(24),W-24,y(H/2),gold,.85);
  for(let i=0;i<3;i++){
   const x=W-40-i*7;
   line(x,y(41),x,y(87-i*10),gold,.8);line(x,y(41),x-48+i*10,y(41),gold,.8);
   dot(x,y(87-i*10),1.7,gold);
  }
 }
 line(219,24,219,H-24,gold,.85)
 // Circuit medallion
 const cx=96,cy=291;
 for(let i=0;i<48;i++){
  const a=i*Math.PI/24,dx=Math.cos(a),dy=Math.sin(a);
  line(cx+dx*66,cy+dy*66,cx+dx*(i%4?69:74),cy+dy*(i%4?69:74),i%4?sky:gold,1.5);
 }
 dot(cx,cy,61,gold);dot(cx,cy,59,ink);dot(cx,cy,52,blue);
 line(96,252,96,268,light,3);dot(96,251,5,ivory);
 rect(52,281,88,18,sky);rect(60,267,72,46,ivory);rect(66,273,60,30,ink);
 for(const x of [83,109]) dot(x,288,5,sky);
 rect(86,307,20,2,blue);rect(76,318,40,5,sky);
 text('S7 ROBOTICS',96,400,15,b,ivory,155);
 text('А Қ Т А У',96,418,9,b,sky);
 const m=518;
 text('S7   /   ROBOTICS',m,84,14,b,blue);
 text('ДИПЛОМ',m,169,67,s,ink);
 line(383,198,497,198);line(539,198,653,198);dot(m,198,5,gold);dot(m,198,2,ivory);
 text(f.student,m,274,33,b,ink,548);
 line(252,292,784,292,gold,.55);
 text('«'+f.program+'»',m,344,21,b,blue,532);
 text(f.reason,m,379,16,r,muted,530);
 text('МАРАПАТТАЛАДЫ',m,417,17,b,ink);
 text(f.date.split('-').reverse().join('.'),367,499,14,b,ink,185);
 text(f.mentor || '',664,499,13,b,ink,184);
 for(const x of [367,664])line(x-96,511,x+96,511,gold,.8);
 text('Берілген күні',367,531,10,r,muted);
 text(f.mentor?'Ментор':'Ментордың қолы',664,531,10,r,muted);
 return doc.save()
}
