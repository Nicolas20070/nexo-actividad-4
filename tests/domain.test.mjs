import test from 'node:test';
import assert from 'node:assert/strict';
import {validity,scoreEvaluation,buildAlerts,normalizeNit,csv,daysLeft,datePlus} from '../server/domain.mjs';
test('Vigencias: límites -1, 0, 1, 30, 31, 60 y 61 días',()=>{
 const base='2026-11-04';
 for(const [days,label,tone] of [[-1,'Vencido','danger'],[0,'Vence hoy','danger'],[1,'Próximo a vencer','warning'],[30,'Próximo a vencer','warning'],[31,'Próximo a vencer','info'],[60,'Próximo a vencer','info'],[61,'Vigente','success']]){
   assert.deepEqual(validity(datePlus(days,base),base),{label,tone,days});
 }
});
test('La cuenta de días atraviesa el año bisiesto sin usar horas locales',()=>{assert.equal(daysLeft('2028-03-01','2028-02-28'),2);});
test('Evaluación de referencia produce exactamente 82/100',()=>assert.equal(scoreEvaluation([30,25,20,15,10],[4,5,4,3,4]),82));
test('Rechaza pesos incompletos y notas fuera de escala',()=>{assert.throws(()=>scoreEvaluation([30,25,20,15,5],[4,5,4,3,4]));assert.throws(()=>scoreEvaluation([30,25,20,15,10],[4,6,4,3,4]));assert.throws(()=>scoreEvaluation([30,25,20,15,10],[4,0,4,3,4]));});
test('El NIT conserva equivalencia al cambiar puntos y separadores',()=>assert.equal(normalizeNit('900.123.456-7'),normalizeNit('9001234567')));
test('Alertas no duplican eventos y excluyen un RUT sin vencimiento',()=>{
 const d={contracts:[{id:'c',code:'CT-1',title:'Servicio',end_date:'2026-11-20',status:'En renovación',supplier_id:'s'}],documents:[{id:'d',name:'RUT',rule:'sin_vencimiento',due_date:null}],obligations:[],commitments:[],evaluations:[],suppliers:[]};
 const a=buildAlerts(d,'2026-11-04');assert.equal(a.length,1);assert.equal(a[0].type,'Contrato');assert.deepEqual(buildAlerts(d,'2026-11-04'),a);
 d.contracts[0].end_date='2027-03-01';assert.equal(buildAlerts(d,'2026-11-04').length,0);
});
test('Revisión interna no se confunde con caducidad del documento',()=>{
 const a=buildAlerts({contracts:[],documents:[{id:'d',name:'Certificado',rule:'revision',review_date:'2026-11-05'}],obligations:[],commitments:[],evaluations:[],suppliers:[]},'2026-11-04');assert.equal(a[0].type,'Revisión documental');assert.equal(a[0].days,1);
});
test('Compromisos cumplidos no producen una alerta pendiente',()=>{const a=buildAlerts({contracts:[],documents:[],obligations:[],commitments:[{id:'c',status:'Cumplido',due_date:'2026-01-01'}],evaluations:[],suppliers:[]},'2026-11-04');assert.equal(a.length,0);});
test('CSV protege celdas que una hoja de cálculo podría evaluar',()=>{assert.match(csv([['=SUM(A1:A2)','nombre "x"']]),/"'=SUM/);assert.match(csv([['a"b']]),/"a""b"/);});
