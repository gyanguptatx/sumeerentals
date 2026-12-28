(() => {
'use strict';
const cfg=window.SUMEE_SUPABASE;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);
const $=s=>document.querySelector(s), $$=(s,root=document)=>[...root.querySelectorAll(s)];
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(n||0));
const fmt=d=>d?new Date(d).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'—';
const fmtDashboard=(d,short=false)=>{if(!d)return '—';const date=new Date(d);if(Number.isNaN(date.getTime()))return '—';return date.toLocaleString('en-US',{weekday:short?'short':'long',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});};
const fmtDate=d=>{if(!d)return '—';const m=String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);if(m){const date=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));return Number.isNaN(date.getTime())?'—':date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});}const date=new Date(d);return Number.isNaN(date.getTime())?'—':date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});};
const localInput=d=>{const x=new Date(d);x.setMinutes(x.getMinutes()-x.getTimezoneOffset());return x.toISOString().slice(0,16)};
const dateInput=d=>{const x=new Date(d);x.setMinutes(x.getMinutes()-x.getTimezoneOffset());return x.toISOString().slice(0,10)};
const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const state={items:[],customers:[],orders:[],partners:[],categories:[],receivables:[],availability:[],editAvailability:[],itemFilter:'active',newAvailabilityValid:false,editAvailabilityValid:false,newOrderLines:[],editOrderLines:[],nextLineId:1};
const modal=$('#modal'), mc=$('#modalContent');
function toast(msg,error=false){const el=$('#appMessage');el.textContent=msg;el.hidden=false;el.style.background=error?'#fdeaea':'#fff4d6';clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,5000)}
function showModal(title,html,wide=false){modal.classList.toggle('modal-wide',!!wide);mc.innerHTML=`<h2>${esc(title)}</h2>${html}`;modal.showModal()}
$('.modal-close').onclick=()=>modal.close();
function go(page,customerId){if(state.savingNewOrder)return;$$('.page').forEach(x=>x.classList.remove('active'));$$('.navtab').forEach(x=>x.classList.toggle('active',x.dataset.page===page));$('#'+page)?.classList.add('active');window.scrollTo({top:0,behavior:'smooth'});({dashboard:loadDashboard,customers:loadCustomers,items:loadItems,receivable:loadReceivables,partners:loadPartners,accounting:loadAccounting,availability:prepareAvailability,neworder:()=>prepareNewOrder(customerId)}[page]||(()=>{}))()}
$$('.navtab').forEach(b=>b.onclick=()=>go(b.dataset.page));document.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)go(b.dataset.go)});

async function requireAdmin(){
    const {data:{session}} = await db.auth.getSession();
    if(!session) return false;

    const {data,error} = await db
        .from('admin_users')
        .select('user_id,email,active,role')
        .eq('user_id',session.user.id)
        .maybeSingle();

    if(error || !data?.active || data.role !== 'admin'){
        await db.auth.signOut();
        return false;
    }

    $('#adminEmail').textContent = session.user.email;
    return true;
}
async function boot(){const ok=await requireAdmin();$('#loginScreen').hidden=ok;$('#adminApp').hidden=!ok;if(ok){setDefaults();await Promise.all([loadItems(),loadCustomers(),loadCategories()]);await loadDashboard()}}
$('#loginForm').onsubmit=async e=>{e.preventDefault();$('#loginMessage').textContent='Signing in…';const {error}=await db.auth.signInWithPassword({email:$('#loginEmail').value.trim(),password:$('#loginPassword').value});if(error){$('#loginMessage').textContent=error.message;return}if(!await requireAdmin()){$('#loginMessage').textContent='This account is not authorized as a SuMee admin.';return}$('#loginScreen').hidden=true;$('#adminApp').hidden=false;$('#loginMessage').textContent='';setDefaults();await Promise.all([loadItems(),loadCustomers(),loadCategories(),loadDashboard()])};
$('#signOut').onclick=async()=>{await db.auth.signOut();location.reload()};

function setDefaults(){const now=new Date(),event=new Date(now);event.setDate(event.getDate()+7);event.setHours(17,0,0,0);const delivery=new Date(event);delivery.setHours(13);const pickup=new Date(event);pickup.setDate(pickup.getDate()+1);pickup.setHours(10);$('#orderEvent').value=localInput(event);$('#orderDelivery').value=localInput(delivery);$('#orderPickup').value=localInput(pickup);const y=new Date(now.getFullYear(),0,1);$('#accountingFrom').value=dateInput(y);$('#accountingTo').value=dateInput(now);updateRelease()}
// Availability is expressed in Dallas time, even on a device in another time zone.
const availabilityZone='America/Chicago';
const availabilityClock=new Intl.DateTimeFormat('en-CA',{timeZone:availabilityZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function availabilityWallTime(date){
 const parts=Object.fromEntries(availabilityClock.formatToParts(date).map(p=>[p.type,p.value]));
 return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
function availabilityInstant(value){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value||''))return null;
 const wall=new Date(value+':00Z');
 if(!Number.isFinite(wall.getTime())||wall.toISOString().slice(0,16)!==value)return null;
 // Dallas uses UTC-5 or UTC-6. Match the actual displayed wall time;
 // during fall-back, choose the earlier occurrence of an ambiguous hour.
 for(const offset of [5,6]){
  const candidate=new Date(wall.getTime()+offset*3600000);
  if(availabilityWallTime(candidate)===value)return candidate;
 }
 return null;
}
function availabilityDefaults(now=new Date()){
 // UTC and Dallas full-hour boundaries coincide, including DST transitions.
 let next=new Date((Math.floor(now.getTime()/3600000)+1)*3600000);
 let from=availabilityWallTime(next);
 // Avoid a fall-back default that would resolve to an already-past 1 AM.
 while(availabilityInstant(from)<=now){next=new Date(next.getTime()+3600000);from=availabilityWallTime(next)}
 const pickupWall=new Date(from+':00Z');
 pickupWall.setUTCDate(pickupWall.getUTCDate()+1);
 let pickup=pickupWall.toISOString().slice(0,16);
 // On spring-forward day, 2 AM may not exist; advance to the next valid hour.
 while(!availabilityInstant(pickup)){pickupWall.setUTCHours(pickupWall.getUTCHours()+1);pickup=pickupWall.toISOString().slice(0,16)}
 return {from,pickup};
}
let availabilityRequest=0;
function prepareAvailability(){
 const {from,pickup}=availabilityDefaults();
 $('#availabilityFrom').value=from;
 $('#availabilityPickup').value=pickup;
 clearAvailabilityResults();
}
function clearAvailabilityResults(){
 availabilityRequest++;
 $('#availabilityBody').innerHTML='';
 $('#checkAvailability').disabled=false;
}
['#availabilityFrom','#availabilityPickup'].forEach(id=>$(id).addEventListener('input',clearAvailabilityResults));
function updateRelease(){if(!$('#orderPickup').value)return;const d=new Date($('#orderPickup').value);d.setHours(d.getHours()+2);$('#releaseTime').textContent=fmt(d)}
$('#orderPickup').addEventListener('change',updateRelease);

async function loadDashboard(){
 const [{data:o,error},{data:orderRows,error:orderError},{data:customerRows,error:customerError}]=await Promise.all([
  db.from('vw_order_financials').select('*').neq('order_status','Cancelled').order('event_date_time'),
  db.from('orders').select('order_id,customer_id,notes,event_address,event_city'),
  db.from('customers').select('customer_id,phone,address,city')
 ]);
 if(error||orderError||customerError)return toast((error||orderError||customerError).message,true);
 const orderById=new Map((orderRows||[]).map(r=>[String(r.order_id),r]));
 const customerById=new Map((customerRows||[]).map(r=>[String(r.customer_id),r]));
 state.orders=(o||[]).map(r=>{
  const raw=orderById.get(String(r.order_id))||{}, customer=customerById.get(String(r.customer_id))||{};
  return {...r,
   notes:raw.notes||r.notes||'',
   event_address:raw.event_address||r.event_address||'',
   event_city:raw.event_city||r.event_city||'',
   phone:customer.phone||r.phone||'',
   customer_address:customer.address||'',
   customer_city:customer.city||''
  };
 });
 // Fetch each order's rental lines once and attach them to its dashboard record.
 const dashboardOrderIds=state.orders.map(x=>x.order_id);
 const dashboardItems=new Map();
 if(dashboardOrderIds.length){
  const {data:lines,error:linesError}=await db.from('order_items').select('order_id,quantity,items(item_name)').in('order_id',dashboardOrderIds);
  if(linesError)return toast(linesError.message,true);
  (lines||[]).forEach(line=>{
   const id=String(line.order_id);
   if(!dashboardItems.has(id))dashboardItems.set(id,[]);
   dashboardItems.get(id).push({name:line.items?.item_name||'Item',qty:Number(line.quantity)||0});
  });
 }
 state.orders.forEach(x=>{x.dashboardItems=dashboardItems.get(String(x.order_id))||[]});
 const start=new Date();start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+11);
 const valid=d=>d&&Number.isFinite(new Date(d).getTime());
 const delivered=x=>x.delivery_status==='Delivered';
 const picked=x=>x.pickup_status==='Picked Up';
 const deliveries=state.orders.filter(x=>valid(x.delivery_request_date_time)&&new Date(x.delivery_request_date_time)<end&&!delivered(x)&&!picked(x)).sort((a,b)=>new Date(a.delivery_request_date_time)-new Date(b.delivery_request_date_time));
 const pickups=state.orders.filter(x=>valid(x.pickup_request_date_time)&&delivered(x)&&!picked(x)).sort((a,b)=>new Date(a.pickup_request_date_time)-new Date(b.pickup_request_date_time));
 const ids=new Set([...deliveries,...pickups].map(x=>String(x.order_id)));
 const future=state.orders.filter(x=>valid(x.event_date_time)&&new Date(x.event_date_time)>new Date()&&!ids.has(String(x.order_id))&&!picked(x)).sort((a,b)=>new Date(a.event_date_time)-new Date(b.event_date_time));
 const history=state.orders.filter(x=>delivered(x)||picked(x)).sort((a,b)=>new Date(b.actual_pickup_date_time||b.actual_delivery_date_time||b.pickup_request_date_time||0)-new Date(a.actual_pickup_date_time||a.actual_delivery_date_time||a.pickup_request_date_time||0)).slice(0,100);
 $('#fulfillmentHistory tbody').innerHTML=history.length?history.map(x=>`<tr><td><button class="text-btn order-open" data-id="${esc(x.order_id)}">${esc(x.order_number)}</button></td><td>${esc(x.customer_name)}</td><td>${fmtDashboard(x.actual_delivery_date_time||x.delivery_request_date_time,true)}</td><td>${fmtDashboard(x.actual_pickup_date_time||x.pickup_request_date_time,true)}</td><td>${esc(x.delivery_status||'—')}</td><td>${esc(x.pickup_status||'—')}</td><td>${x.pickup_status==='Picked Up'?`<button type="button" class="secondary v36-undo" data-id="${esc(x.order_id)}" data-action="undo_pickup">Undo Pickup</button>`:x.delivery_status==='Delivered'&&x.pickup_status==='Pending'?`<button type="button" class="secondary v36-undo" data-id="${esc(x.order_id)}" data-action="undo_delivery">Undo Delivery</button>`:'—'}</td></tr>`).join(''):'<tr><td colspan="7" class="empty-state">No fulfillment activity.</td></tr>';
 renderDispatch('#upcomingDeliveries',deliveries,'delivery_request_date_time','delivery');
 renderDispatch('#upcomingPickups',pickups,'pickup_request_date_time','pickup');
 $('#futureEventsTable tbody').innerHTML=future.length?future.map(x=>`<tr><td><button class="text-btn order-open" data-id="${x.order_id}">${esc(x.order_number)}</button></td><td>${esc(x.customer_name)}${x.phone?` - ${dashboardPhoneLink(x.phone)}`:''}</td><td>${dashboardMapLink(x)}${dashboardItemsHTML(x)}</td><td>${fmtDashboard(x.event_date_time,true)}</td><td>${fmtDashboard(x.delivery_request_date_time,true)}</td><td>${fmtDashboard(x.pickup_request_date_time,true)}</td><td>${money(x.amount_pending)}</td><td>${esc(x.order_status)}</td></tr>`).join(''):`<tr><td colspan="8" class="empty-state">No additional future events.</td></tr>`;
 applyLabels()
}
function dashboardAddress(x){
 const event=[x.event_address,x.event_city].filter(v=>String(v||'').trim()).join(', ');
 if(event)return event;
 return [x.customer_address,x.customer_city].filter(v=>String(v||'').trim()).join(', ')||'—'
}
function dashboardMapLink(x){
 const address=dashboardAddress(x);
 if(address==='—')return '—';
 const encoded=encodeURIComponent(address);
 return `<a class="dashboard-action-link" href="https://www.google.com/maps/search/?api=1&query=${encoded}" target="_blank" rel="noopener noreferrer" title="Open address in Google Maps">${esc(address)}</a> <a class="dashboard-map-alternative" href="https://maps.apple.com/?q=${encoded}" target="_blank" rel="noopener noreferrer" aria-label="Open address in Apple Maps">Apple Maps</a>`;
}
function dashboardPhoneLink(phone){
 const shown=String(phone||'').trim();
 const digits=shown.replace(/[^\d+]/g,'');
 return digits?`<a class="dashboard-action-link" href="tel:${esc(digits)}">${esc(shown)}</a>`:'—';
}
function dashboardItemsHTML(order){
 const items=order.dashboardItems||[];
 return `<div class="dashboard-items"><strong>Items:</strong>${items.length?`<div class="dashboard-item-lines">${items.map(item=>`<div>${esc(item.name)} × ${item.qty}</div>`).join('')}</div>`:'<div class="dashboard-item-lines">No items listed</div>'}</div>`;
}
function renderDispatch(sel,rows,dateField,type){
 $(sel).innerHTML=rows.length?`<div class="dispatch-list">${rows.map(x=>`<div class="dispatch-row"><div class="dispatch-info"><div><button class="text-btn order-open" data-id="${x.order_id}"><strong>${esc(x.order_number)}</strong></button></div><div><strong>Customer:</strong> ${esc(x.customer_name)}</div><div><strong>Phone:</strong> ${dashboardPhoneLink(x.phone)}</div><div><strong>${type==='delivery'?'Delivery Date / Time':'Pickup Date / Time'}:</strong> ${fmtDashboard(x[dateField])}</div>${type==='delivery'?`<div><strong>Event Date:</strong> ${fmtDashboard(x.event_date_time)}</div>`:''}<div><strong>Address:</strong> ${dashboardMapLink(x)}</div>${dashboardItemsHTML(x)}${String(x.notes||'').trim()?`<div class="dispatch-notes"><strong>Notes:</strong> ${esc(x.notes)}</div>`:''}</div><button class="fulfill primary v36-fulfill-btn" data-id="${esc(x.order_id)}" data-type="${type}" type="button">${type==='delivery'?'Mark Delivered':'Mark Picked Up'}</button></div>`).join('')}</div>`:`<div class="empty-state">Nothing scheduled.</div>`
}

async function loadCustomers(){const [{data,error},{data:orders,error:oe}]=await Promise.all([db.from('vw_customer_lifetime_value').select('*').order('customer_name'),db.from('vw_order_financials').select('customer_id,amount_pending,order_status')]);if(error||oe){toast((error||oe).message,true);return false}const due=new Map();(orders||[]).filter(o=>o.order_status!=='Cancelled').forEach(o=>due.set(String(o.customer_id),(due.get(String(o.customer_id))||0)+Number(o.amount_pending||0)));state.customers=(data||[]).map(c=>({...c,amount_due:due.get(String(c.customer_id))||0}));renderCustomers();fillCustomerSelect();return true}
function renderCustomers(){const q=$('#customerSearch').value.toLowerCase();const rows=state.customers.filter(c=>`${c.customer_name} ${c.phone} ${c.email} ${c.city}`.toLowerCase().includes(q));$('#customerTable tbody').innerHTML=rows.length?rows.map(c=>`<tr><td>${esc(c.customer_name)}</td><td>${esc(c.phone)}</td><td><strong>${money(c.lifetime_value)}</strong></td><td><strong class="${Number(c.amount_due)>0?'danger':''}">${money(c.amount_due)}</strong></td><td class="customer-actions"><button class="text-btn customer-edit" data-id="${c.customer_id}">View/Edit Customer</button><button class="text-btn customer-new-order" data-id="${c.customer_id}">New Order</button><button class="text-btn customer-orders" data-id="${c.customer_id}">View/Edit Orders</button><button class="text-btn customer-payments" data-id="${c.customer_id}">Add/Edit Payments</button></td></tr>`).join(''):`<tr><td colspan="5" class="empty-state">No customers found.</td></tr>`;applyLabels()}
$('#customerSearch').oninput=renderCustomers;
function fillCustomerSelect(selected=$('#orderCustomer').value){
 const select=$('#orderCustomer');
 const id=selected==null?'':String(selected);
 select.innerHTML='<option value="">-- Select Customer --</option>'+state.customers.map(c=>`<option value="${esc(c.customer_id)}">${esc(c.customer_name)} — ${esc(c.phone)}</option>`).join('');
 select.value=state.customers.some(c=>String(c.customer_id)===id)?id:'';
 return select.value===id;
}
$('#addCustomer').onclick=()=>customerEditor();
function customerEditor(c={}){showModal(c.customer_id?'Edit Customer':'Add Customer',`<form id="customerForm" class="modal-grid"><label>Name<input name="customer_name" required value="${esc(c.customer_name)}"></label><label>Phone<input name="phone" required value="${esc(c.phone)}"></label><label>Email<input name="email" type="email" value="${esc(c.email)}"></label><label>City<input name="city" value="${esc(c.city)}"></label><label class="wide">Address<input name="address" value="${esc(c.address)}"></label><label>State<input name="state" value="${esc(c.state||'TX')}"></label><label>ZIP<input name="zip_code" value="${esc(c.zip_code)}"></label><div class="modal-actions wide"><button class="primary" type="submit">Save Customer</button></div></form>`);$('#customerForm').onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));const q=c.customer_id?db.from('customers').update(v).eq('customer_id',c.customer_id):db.from('customers').insert(v);const {error}=await q;if(error)return toast(error.message,true);modal.close();toast('Customer saved.');await loadCustomers()}}

async function loadItems(){const {data,error}=await db.from('items').select('*').order('item_name');if(error)return toast(error.message,true);state.items=data||[];renderItems()}
function renderItems(){const rows=state.items.filter(i=>state.itemFilter==='all'||(state.itemFilter==='active'?i.active:!i.active));$('#itemsBody').innerHTML=rows.length?rows.map(i=>`<tr><td>${esc(i.item_name)}</td><td>${esc(i.description)}</td><td>${i.qty_on_hand}</td><td>${money(i.unit_price)}</td><td><span class="status-pill ${i.active?'yes':'no'}">${i.active?'Yes':'No'}</span></td><td><button class="text-btn item-edit" data-id="${i.item_id}">Edit</button></td></tr>`).join(''):`<tr><td colspan="6" class="empty-state">No ${state.itemFilter==='active'?'active ':state.itemFilter==='inactive'?'inactive ':''}items.</td></tr>`;applyLabels()}
$('#itemFilters').onclick=e=>{const b=e.target.closest('[data-item-filter]');if(!b)return;state.itemFilter=b.dataset.itemFilter;$$('#itemFilters [data-item-filter]').forEach(x=>x.classList.toggle('active',x===b));renderItems()};
$('#newItem').onclick=()=>itemEditor();
function itemEditor(i={}){showModal(i.item_id?'Edit Item':'Add Item',`<form id="itemForm" class="modal-grid"><label>Item Name<input name="item_name" required value="${esc(i.item_name)}"></label><label>Total Qty<input name="qty_on_hand" type="number" min="0" required value="${i.qty_on_hand??0}"></label><label class="wide">Description<input name="description" value="${esc(i.description)}"></label><label>Unit Price<input name="unit_price" type="number" min="0" step=".01" required value="${i.unit_price??0}"></label><label>Active<select name="active"><option value="true" ${i.active!==false?'selected':''}>Yes</option><option value="false" ${i.active===false?'selected':''}>No</option></select></label><div class="modal-actions wide"><button class="primary" type="submit">Save Item</button></div></form>`);$('#itemForm').onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));v.qty_on_hand=+v.qty_on_hand;v.unit_price=+v.unit_price;v.active=v.active==='true';const q=i.item_id?db.from('items').update(v).eq('item_id',i.item_id):db.from('items').insert(v);const {error}=await q;if(error)return toast(error.message,true);modal.close();toast('Item saved.');await loadItems()}}

async function checkAvailability(from,pickup,exclude=null){if(!from||!pickup)return [];const args={p_delivery_date_time:new Date(from).toISOString(),p_pickup_date_time:new Date(pickup).toISOString(),p_exclude_order_id:exclude};const {data,error}=await db.rpc('check_inventory_availability',args);if(error){toast(error.message,true);return []}return data||[]}
$('#checkAvailability').onclick=async()=>{
 const from=availabilityInstant($('#availabilityFrom').value),pickup=availabilityInstant($('#availabilityPickup').value);
 if(!from||!pickup)return toast('Enter valid Dallas date/times. During the spring DST change, 2 AM does not exist.',true);
 if(pickup<=from)return toast('Expected pickup must be after Needed From.',true);
 const request=++availabilityRequest;
 $('#checkAvailability').disabled=true;
 try{
  const rows=await checkAvailability(from.toISOString(),pickup.toISOString());
  if(request!==availabilityRequest)return;
  $('#availabilityBody').innerHTML=rows.map(i=>`<tr><td>${esc(i.item_name)}</td><td>${i.qty_on_hand}</td><td>${i.qty_reserved}</td><td><strong>${i.qty_available}</strong></td></tr>`).join('')||'<tr><td colspan="4" class="empty-state">No active items.</td></tr>';
  applyLabels();
 }catch(e){if(request===availabilityRequest)toast(e.message||'Availability check failed.',true)}
 finally{if(request===availabilityRequest)$('#checkAvailability').disabled=false}
};

function linesFor(edit=false){return edit?state.editOrderLines:state.newOrderLines}
function lineRoot(edit=false){return edit?$('#editItems'):$('#orderItems')}
function newLineId(){return `line-${state.nextLineId++}`}
function normalizeLine(line={}){const itemId=line.item_id??line.itemId??null;const item=itemId!=null?state.items.find(x=>String(x.item_id)===String(itemId)):null;return {rowId:line.rowId||newLineId(),itemId:itemId==null?'':String(itemId),qty:Math.max(1,parseInt(line.quantity??line.qty??1,10)||1),unitPrice:Number(line.unit_price??line.unitPrice??item?.unit_price??0)}}
function itemOptionsForLine(line,edit=false){const used=new Set(linesFor(edit).filter(x=>x.rowId!==line.rowId&&x.itemId).map(x=>String(x.itemId)));return `<option value="">-- Select Item --</option>`+state.items.filter(i=>i.active||String(i.item_id)===String(line.itemId)).map(i=>`<option value="${i.item_id}" ${String(i.item_id)===String(line.itemId)?'selected':''} ${used.has(String(i.item_id))?'disabled':''}>${esc(i.item_name)}</option>`).join('')}
function renderOrderLines(edit=false){const root=lineRoot(edit);if(!root)return;const lines=linesFor(edit);root.querySelector('tbody').innerHTML=lines.map(line=>`<tr data-row-id="${line.rowId}"><td><select class="line-item">${itemOptionsForLine(line,edit)}</select></td><td><input class="line-qty" type="number" min="1" step="1" value="${line.qty}"></td><td><input class="line-price" type="number" min="0" step=".01" value="${Number(line.unitPrice||0).toFixed(2)}"></td><td class="line-amount">${money(line.qty*line.unitPrice)}</td><td><button type="button" class="text-btn line-remove">Remove</button></td></tr>`).join('');recalcOrder(edit)}
function getLine(edit,rowId){return linesFor(edit).find(x=>x.rowId===rowId)}
function addOrderLine(edit=false,line={}){const active=state.items.filter(x=>x.active);if(!active.length&&!line.item_id&&!line.itemId)return toast('No active rental items are available.',true);const used=new Set(linesFor(edit).filter(x=>x.itemId).map(x=>String(x.itemId)));if(!line.item_id&&!line.itemId&&used.size>=active.length)return toast('All active items are already on this order.',true);linesFor(edit).push(normalizeLine(line));renderOrderLines(edit);invalidateAvailability(edit)}
function removeOrderLine(edit,rowId){const key=edit?'editOrderLines':'newOrderLines';state[key]=state[key].filter(x=>x.rowId!==rowId);renderOrderLines(edit);invalidateAvailability(edit)}
function handleLineChange(edit,rowId,kind,value){const line=getLine(edit,rowId);if(!line)return;if(kind==='item'){if(value&&linesFor(edit).some(x=>x.rowId!==rowId&&String(x.itemId)===String(value))){toast('That item is already on this order. Change its quantity in the existing row.',true);renderOrderLines(edit);return}line.itemId=value?String(value):'';line.qty=1;const item=state.items.find(x=>String(x.item_id)===String(value));line.unitPrice=item?Number(item.unit_price||0):0;}else if(kind==='qty'){const n=parseInt(value,10);line.qty=Number.isFinite(n)&&n>=1?n:1;}else if(kind==='price'){const n=Number(value);line.unitPrice=Number.isFinite(n)&&n>=0?n:0;}renderOrderLines(edit);invalidateAvailability(edit)}
function validOrderDates(event,delivery,pickup){if(!event||!delivery||!pickup){toast('Event, delivery and pickup date/time are required.',true);return false}const e=new Date(event),d=new Date(delivery),p=new Date(pickup);if([e,d,p].some(x=>Number.isNaN(x.getTime()))){toast('Enter valid event, delivery and pickup date/time.',true);return false}if(p<=d){toast('Pickup must be after delivery.',true);return false}return true}
function invalidateAvailability(edit=false){if(edit){state.editAvailabilityValid=false;const st=$('#editAvailabilityStatus');if(st){st.textContent='Not checked';st.className='availability-status'}const r=$('#editAvailabilityResult');if(r){r.hidden=true;r.innerHTML=''}}else{state.newAvailabilityValid=false;const st=$('#orderAvailabilityStatus');if(st){st.textContent='Not checked';st.className='availability-status'}const r=$('#orderAvailabilityResult');if(r){r.hidden=true;r.innerHTML=''}}}
function lineSum(edit=false){return linesFor(edit).reduce((sum,l)=>sum+(Number(l.qty)||0)*(Number(l.unitPrice)||0),0)}
function calcNewOrder(){const s=lineSum(false);$('#suggested').textContent=money(s);$('#total').textContent=money(s+Number($('#setup').value||0)+Number($('#deliveryFee').value||0)-Number($('#discount').value||0))}
function recalcOrder(edit){edit?calcEditOrder():calcNewOrder()}
function addNewOrderRow(){addOrderLine(false,{})}
function requestedItems(edit=false){return new Map(linesFor(edit).filter(x=>x.itemId).map(x=>[String(x.itemId),Math.max(1,parseInt(x.qty,10)||1)]))}
async function runOrderAvailability(edit=false,orderId=null,silent=false){const event=edit?$('#editEvent').value:$('#orderEvent').value,from=edit?$('#editDelivery').value:$('#orderDelivery').value,pickup=edit?$('#editPickup').value:$('#orderPickup').value;if(!validOrderDates(event,from,pickup))return false;const lines=linesFor(edit);if(!lines.length){toast('Add at least one rental item.',true);return false}if(lines.some(x=>!x.itemId)){toast('Select an item for every rental row before checking availability.',true);return false}const req=requestedItems(edit);if(req.size!==lines.length){toast('Each rental item can appear only once on an order.',true);return false}const availability=await checkAvailability(from,pickup,edit?orderId:null);const byId=new Map(availability.map(x=>[String(x.item_id),x]));const results=[];let ok=true;for(const [id,qty] of req){const item=state.items.find(x=>String(x.item_id)===id),a=byId.get(id),available=Number(a?.qty_available??0),pass=qty<=available;ok=ok&&pass;results.push({name:item?.item_name||'Item',qty,available,pass})}const status=edit?$('#editAvailabilityStatus'):$('#orderAvailabilityStatus'),box=edit?$('#editAvailabilityResult'):$('#orderAvailabilityResult');status.textContent=ok?'Availability passed':'Availability failed';status.className=`availability-status ${ok?'passed':'failed'}`;box.hidden=false;box.innerHTML=`<strong>${ok?'All requested items are available.':'Inventory conflict found.'}</strong><div class="availability-lines">${results.map(x=>`<div class="${x.pass?'ok':'bad'}">${esc(x.name)} — Requested: ${x.qty} / Available: ${x.available} ${x.pass?'✓':'✗'}</div>`).join('')}</div>`;if(edit)state.editAvailabilityValid=ok;else state.newAvailabilityValid=ok;if(!silent)toast(ok?'Availability check passed.':'One or more requested quantities are not available.',!ok);return ok}
$$('#setup,#deliveryFee,#discount').forEach(x=>x.oninput=calcNewOrder);$('#addItem').onclick=()=>addNewOrderRow();$('#checkOrderAvailability').onclick=()=>runOrderAvailability(false);
$('#orderDelivery').onchange=()=>{invalidateAvailability(false);updateRelease()};$('#orderPickup').addEventListener('change',()=>invalidateAvailability(false));$('#orderEvent').onchange=()=>invalidateAvailability(false);
function prefillCustomer(id){
 const c=state.customers.find(x=>String(x.customer_id)===String(id));
 $('#orderAddress').value=c?.address||'';
 $('#orderCity').value=c?.city||'';
}
$('#orderCustomer').onchange=e=>prefillCustomer(e.target.value);
let orderPreparation=0;
function orderButtonsDisabled(){
 const disabled=!!(state.preparingNewOrder||state.savingNewOrder);
 $('#orderCustomer').disabled=disabled;
 $('#saveDraft').disabled=disabled;
 $('#confirmOrder').disabled=disabled;
}
async function prepareNewOrder(customerId){
 const request=++orderPreparation;
 const target=customerId==null?$('#orderCustomer').value:String(customerId);
 state.preparingNewOrder=true;
 orderButtonsDisabled();
 try{
  // Refresh even if the cache is nonempty: a customer may have just been created.
  const [,loaded]=await Promise.all([loadItems(),loadCustomers()]);
  if(request!==orderPreparation)return;
  if(!loaded){fillCustomerSelect('');toast('Customer list could not be refreshed. Open New Order again and retry.',true);return}
  if(target&&!state.customers.some(c=>String(c.customer_id)===target)){
   // The financial view may not yet include a newly created customer. Verify
   // their exact ID directly in the customers table, never choose another.
   const {data,error}=await db.from('customers').select('*').eq('customer_id',target).maybeSingle();
   if(request!==orderPreparation)return;
   if(error||!data){fillCustomerSelect('');toast('The requested customer could not be loaded. Select the correct customer before saving.',true);return}
   state.customers.push(data);
  }
  fillCustomerSelect(target);
  if(customerId!=null)prefillCustomer(target);
  if(!state.newOrderLines.length)addNewOrderRow();else renderOrderLines(false);
  invalidateAvailability(false);
 }catch(e){
  if(request===orderPreparation){fillCustomerSelect('');toast(e.message||'Could not prepare the order.',true)}
 }finally{
  if(request===orderPreparation){state.preparingNewOrder=false;orderButtonsDisabled()}
 }
}
async function saveNewOrder(status){
 if(state.preparingNewOrder||state.savingNewOrder)return;
 const selectedId=$('#orderCustomer').value;
 if(!selectedId||!state.customers.some(c=>String(c.customer_id)===selectedId))return toast('Select the correct customer before saving the order.',true);
 const rows=state.newOrderLines.map(r=>({...r}));
 if(!rows.length)return toast('Add at least one rental item.',true);
 if(rows.some(r=>!r.itemId))return toast('Select an item for every rental row.',true);
 if(requestedItems(false).size!==rows.length)return toast('Each item can appear only once on an order.',true);
 if(!validOrderDates($('#orderEvent').value,$('#orderDelivery').value,$('#orderPickup').value))return;
 if(status==='Confirmed'&&!state.newAvailabilityValid)return toast('Check availability before confirming the order.',true);
 // Capture a single immutable customer ID and form snapshot for this save.
 const payload={customer_id:+selectedId,event_date_time:new Date($('#orderEvent').value).toISOString(),event_address:$('#orderAddress').value.trim(),event_city:$('#orderCity').value.trim(),delivery_request_date_time:new Date($('#orderDelivery').value).toISOString(),pickup_request_date_time:new Date($('#orderPickup').value).toISOString(),setup_fee:+$('#setup').value||0,delivery_fee:+$('#deliveryFee').value||0,discount_amount:+$('#discount').value||0,order_status:status,notes:$('#orderNotes').value.trim()};
 state.savingNewOrder=true;
 orderButtonsDisabled();
 const form=$('#orderForm');
 form.inert=true;
 let saved=false;
 try{
  // Verify the selected customer against the live table before asking for approval.
  const {data:customer,error:customerError}=await db.from('customers').select('customer_id,customer_name,phone').eq('customer_id',selectedId).maybeSingle();
  if(customerError||!customer||String(customer.customer_id)!==selectedId)return toast('Could not verify the selected customer. No order was created.',true);
  const action=status==='Draft'?'Save a draft order':'Create a confirmed order';
  if(!confirm(`${action} for this customer?\n\nCustomer: ${customer.customer_name||'—'}\nPhone: ${customer.phone||'Not provided'}\n\nClick OK to proceed or Cancel to return to the order.`))return;
  // Recheck inventory after confirmation and before the database write.
  if(status==='Confirmed'&&!await runOrderAvailability(false,null,true))return;
  const {data:o,error}=await db.from('orders').insert(payload).select('order_id,order_number').single();
  if(error)return toast(error.message,true);
  const lines=rows.map(r=>({order_id:o.order_id,item_id:+r.itemId,quantity:+r.qty,unit_price:+r.unitPrice}));
  const {error:le}=await db.from('order_items').insert(lines);
  if(le){
   const {error:rollback}=await db.from('orders').delete().eq('order_id',o.order_id);
   return toast(rollback?`Order ${o.order_number} was created but its items could not be saved. Check it before retrying.`:le.message,true);
  }
  saved=true;
  toast(`${o.order_number} saved as ${status}.`);
  resetOrderForm();
  await Promise.all([loadDashboard(),loadReceivables(),loadCustomers()]);
 }catch(e){
  toast(saved?'Order saved, but the dashboard could not refresh.':(e.message||'Could not save the order. Check existing orders before retrying.'),true);
 }finally{
  form.inert=false;
  state.savingNewOrder=false;
  orderButtonsDisabled();
  if(saved)go('dashboard');
 }
}
$('#saveDraft').onclick=()=>saveNewOrder('Draft');$('#confirmOrder').onclick=()=>saveNewOrder('Confirmed');
function resetOrderForm(){state.newOrderLines=[];$('#orderItems tbody').innerHTML='';$('#orderAddress').value='';$('#orderCity').value='';$('#setup').value=0;$('#deliveryFee').value=0;$('#discount').value=0;$('#orderNotes').value='';setDefaults();fillCustomerSelect('');invalidateAvailability(false);calcNewOrder()}

async function loadReceivables(){const {data,error}=await db.from('vw_receivables').select('*').order('event_date_time',{ascending:true});if(error)return toast(error.message,true);state.receivables=(data||[]).sort((a,b)=>new Date(a.event_date_time||0)-new Date(b.event_date_time||0));renderReceivables()}
function renderReceivables(){const q=$('#receivableSearch').value.toLowerCase();const r=state.receivables.filter(x=>`${x.customer_name} ${x.phone} ${x.email} ${x.city}`.toLowerCase().includes(q));$('#receivableTable tbody').innerHTML=r.length?r.map(x=>`<tr><td>${fmt(x.event_date_time)}</td><td>${fmt(x.pickup_request_date_time)}</td><td><button class="text-btn order-open" data-id="${x.order_id}">${esc(x.order_number)}</button></td><td>${esc(x.customer_name)}</td><td>${esc(x.phone)}</td><td>${money(x.order_total)}</td><td>${money(x.amount_paid)}</td><td><strong class="danger">${money(x.amount_pending)}</strong></td><td><button class="secondary row-payment" data-id="${x.order_id}" data-customer="${x.customer_id}">Add Payment</button></td></tr>`).join(''):`<tr><td colspan="9" class="empty-state">No outstanding receivables.</td></tr>`;applyLabels()}
$('#receivableSearch').oninput=renderReceivables;$('#addPayment').onclick=()=>paymentManager();
async function paymentManager(customerId,orderId){let q=db.from('vw_order_financials').select('order_id,order_number,customer_id,customer_name,total_amount,amount_received,amount_pending').neq('order_status','Cancelled').order('event_date_time',{ascending:false});if(customerId)q=q.eq('customer_id',customerId);const {data,error}=await q;if(error)return toast(error.message,true);if(!data.length)return showModal('Payments','<p>No orders available.</p>');const selected=orderId||data[0].order_id;showModal('Add/Edit Payments',`<div class="payment-manager"><label>Order<select id="payOrderSelect">${data.map(o=>`<option value="${o.order_id}" ${String(o.order_id)===String(selected)?'selected':''}>${esc(o.order_number)} — ${esc(o.customer_name)}</option>`).join('')}</select></label><div id="paymentManagerBody"></div></div>`);$('#payOrderSelect').onchange=()=>renderPaymentOrder(+$('#payOrderSelect').value);renderPaymentOrder(+selected)}
async function renderPaymentOrder(orderId){const [{data:o,error},{data:pays}]=await Promise.all([db.from('vw_order_financials').select('*').eq('order_id',orderId).single(),db.from('payments').select('*').eq('order_id',orderId).order('payment_date_time',{ascending:false})]);if(error)return toast(error.message,true);$('#paymentManagerBody').innerHTML=`<div class="payment-summary"><div><span>Order Total</span><strong>${money(o.total_amount)}</strong></div><div><span>Paid</span><strong>${money(o.amount_received)}</strong></div><div><span>Balance</span><strong>${money(o.amount_pending)}</strong></div></div><div class="payment-head"><h3>Payment History</h3><button class="primary pay-new" data-id="${o.order_id}">+ Add Payment</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Method</th><th>Reference</th><th>Notes</th><th></th></tr></thead><tbody>${pays.length?pays.map(p=>`<tr><td>${fmt(p.payment_date_time)}</td><td>${esc(p.transaction_type)}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)}</td><td>${esc(p.reference_number)}</td><td>${esc(p.notes)}</td><td><button class="text-btn pay-edit" data-id="${p.payment_id}" data-order="${o.order_id}">Edit</button></td></tr>`).join(''):`<tr><td colspan="7">No payments yet.</td></tr>`}</tbody></table></div>`;applyLabels(mc)}
async function paymentForm(orderId,payment){const {data:o,error}=await db.from('vw_order_financials').select('*').eq('order_id',orderId).single();if(error)return toast(error.message,true);showModal(payment?'Edit Payment':'Add Payment',`<div class="payment-summary"><div><span>Order Total</span><strong>${money(o.total_amount)}</strong></div><div><span>Paid</span><strong>${money(o.amount_received)}</strong></div><div><span>Balance</span><strong>${money(o.amount_pending)}</strong></div></div><form id="paymentForm" class="modal-grid"><label>Type<select name="transaction_type"><option ${payment?.transaction_type==='Payment'?'selected':''}>Payment</option><option ${payment?.transaction_type==='Refund'?'selected':''}>Refund</option></select></label><label>Date / Time<input name="payment_date_time" type="datetime-local" value="${localInput(payment?.payment_date_time||new Date())}"></label><label>Amount<input name="amount" type="number" min=".01" step=".01" required value="${payment?.amount??''}"></label><label>Method<select name="payment_method">${['Zelle','Cash','Venmo','Credit Card','Check','Other'].map(x=>`<option ${payment?.payment_method===x?'selected':''}>${x}</option>`).join('')}</select></label><label>Reference<input name="reference_number" value="${esc(payment?.reference_number)}"></label><label class="wide">Notes<input name="notes" value="${esc(payment?.notes)}"></label><div class="modal-actions wide"><button class="primary" type="submit">Save Payment</button></div></form>`);$('#paymentForm').onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));v.order_id=orderId;v.amount=+v.amount;v.payment_date_time=new Date(v.payment_date_time).toISOString();if(v.transaction_type==='Payment'){const allowance=Number(o.amount_pending)+(payment?.transaction_type==='Payment'?Number(payment.amount):0);if(v.amount>allowance+.001)return toast(`Payment exceeds the available balance of ${money(allowance)}.`,true)}const q=payment?db.from('payments').update(v).eq('payment_id',payment.payment_id):db.from('payments').insert(v);const {error}=await q;if(error)return toast(error.message,true);modal.close();toast('Payment saved.');await Promise.all([loadReceivables(),loadDashboard(),loadCustomers()])}}

async function openOrder(orderId){const [{data:o,error},{data:lines},{data:pays}]=await Promise.all([db.from('vw_order_financials').select('*').eq('order_id',orderId).single(),db.from('order_items').select('order_item_id,item_id,quantity,unit_price,items(item_name)').eq('order_id',orderId),db.from('payments').select('*').eq('order_id',orderId).order('payment_date_time',{ascending:false})]);if(error)return toast(error.message,true);showModal(`Order ${o.order_number}`,`<div class="print-brand"><img src="../assets/images/sumee-logo.png" alt="SuMee Party Rentals"></div><div class="order-detail-head"><div><p><strong>${esc(o.customer_name)}</strong> · ${esc(o.order_status)} · ${esc(o.final_status)}</p></div><div class="order-detail-actions">${o.pickup_status==='Picked Up'?'<span class="locked-note">Picked up — order locked</span>':`<button class="primary order-edit-full" data-id="${o.order_id}">Edit Order</button>`}<button class="secondary print-order" data-order-number="${esc(o.order_number)}" data-customer-name="${esc(o.customer_name)}">Print / Save PDF</button></div></div><div class="order-meta"><div><span>Phone</span><strong>${esc(o.phone)}</strong></div><div><span>Email</span><strong>${esc(o.email)}</strong></div><div><span>Event</span><strong>${fmt(o.event_date_time)}</strong></div><div><span>Delivery</span><strong>${fmt(o.delivery_request_date_time)}</strong></div><div><span>Pickup</span><strong>${fmt(o.pickup_request_date_time)}</strong></div><div><span>Balance</span><strong>${money(o.amount_pending)}</strong></div></div><h3>Packing List</h3><div class="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr></thead><tbody>${lines.map(x=>`<tr><td>${esc(x.items?.item_name)}</td><td><strong>${x.quantity}</strong></td><td>${money(x.unit_price)}</td><td>${money(x.quantity*x.unit_price)}</td></tr>`).join('')}</tbody></table></div><div class="order-summary"><div><span>Suggested Price</span><strong>${money(o.suggested_price)}</strong></div><div><span>Setup Fee</span><strong>${money(o.setup_fee)}</strong></div><div><span>Delivery Fee</span><strong>${money(o.delivery_fee)}</strong></div><div><span>Discount</span><strong>−${money(o.discount_amount)}</strong></div><div class="grand-total"><span>Total</span><strong>${money(o.total_amount)}</strong></div><div><span>Received</span><strong>${money(o.amount_received)}</strong></div><div><span>Pending</span><strong>${money(o.amount_pending)}</strong></div></div><h3>Payments</h3>${pays.length?pays.map(p=>`<p>${fmt(p.payment_date_time)} — ${esc(p.transaction_type)} ${money(p.amount)} (${esc(p.payment_method||'')})</p>`).join(''):'<p>No payments yet.</p>'}<div class="modal-actions"><button class="secondary order-add-payment" data-id="${o.order_id}" data-customer="${o.customer_id}">Manage Payments</button></div>`);applyLabels(mc)}

async function editOrder(orderId){const [{data:o,error},{data:lines}]=await Promise.all([db.from('orders').select('*').eq('order_id',orderId).single(),db.from('order_items').select('*').eq('order_id',orderId)]);if(error)return toast(error.message,true);if(o.pickup_status==='Picked Up')return toast('This order has already been picked up and is locked from editing.',true);showModal(`Edit ${o.order_number}`,`<form id="editOrderForm"><div class="order-edit-grid"><label>Event Date / Time<input id="editEvent" type="datetime-local" value="${localInput(o.event_date_time)}"></label><label>Status<select id="editStatus">${['Draft','Confirmed','Completed','Cancelled'].map(x=>`<option ${o.order_status===x?'selected':''}>${x}</option>`).join('')}</select></label><label>Event Address<input id="editAddress" value="${esc(o.event_address)}"></label><label>Event City<input id="editCity" value="${esc(o.event_city)}"></label><label>Delivery Requested<input id="editDelivery" type="datetime-local" value="${localInput(o.delivery_request_date_time)}"></label><label>Pickup Requested<input id="editPickup" type="datetime-local" value="${localInput(o.pickup_request_date_time)}"></label><label class="wide">Notes<textarea id="editNotes">${esc(o.notes)}</textarea></label></div><h3>Rental Items</h3><div class="table-wrap"><table id="editItems"><thead><tr><th>Item</th><th>Qty</th><th>Unit Price</th><th>Item Amount</th><th></th></tr></thead><tbody></tbody></table></div><div class="order-item-actions"><button type="button" class="secondary" id="editAddItem">+ Add Item</button><button type="button" class="secondary" id="checkEditAvailability">Check Availability</button><span class="availability-status" id="editAvailabilityStatus">Not checked</span></div><div id="editAvailabilityResult" class="availability-result" hidden></div><div class="edit-order-pricing"><label>Suggested Price<strong id="editSuggested">$0.00</strong></label><label>Setup Fee<input id="editSetup" type="number" min="0" step=".01" value="${o.setup_fee}"></label><label>Delivery Fee<input id="editDeliveryFee" type="number" min="0" step=".01" value="${o.delivery_fee}"></label><label>Discount<input id="editDiscount" type="number" min="0" step=".01" value="${o.discount_amount}"></label><label class="total-row">Total<strong id="editTotal">$0.00</strong></label></div><div class="edit-order-footer"><span>Availability check excludes this order's current reservation.</span><button class="primary" type="submit">Save Order Changes</button></div></form>`,true);const merged=new Map();(lines||[]).forEach(l=>{const k=String(l.item_id);if(merged.has(k)){const x=merged.get(k);x.quantity=Number(x.quantity||0)+Number(l.quantity||0)}else merged.set(k,{...l})});state.editOrderLines=[...merged.values()].map(normalizeLine);if(!state.editOrderLines.length)state.editOrderLines=[normalizeLine({})];renderOrderLines(true);calcEditOrder();invalidateAvailability(true);$('#editAddItem').onclick=()=>addEditRow({});$('#checkEditAvailability').onclick=()=>runOrderAvailability(true,orderId);['#editSetup','#editDeliveryFee','#editDiscount'].forEach(s=>$(s).oninput=calcEditOrder);['#editEvent','#editDelivery','#editPickup','#editStatus'].forEach(s=>$(s).onchange=()=>invalidateAvailability(true));$('#editOrderForm').onsubmit=e=>saveEditOrder(e,orderId)}
function addEditRow(line={}){return addOrderLine(true,line)}
function calcEditOrder(){const s=lineSum(true);$('#editSuggested').textContent=money(s);$('#editTotal').textContent=money(s+Number($('#editSetup').value||0)+Number($('#editDeliveryFee').value||0)-Number($('#editDiscount').value||0))}
async function saveEditOrder(e,orderId){e.preventDefault();const rows=state.editOrderLines;if(!rows.length)return toast('Add at least one item.',true);if(rows.some(r=>!r.itemId))return toast('Select an item for every rental row.',true);if(requestedItems(true).size!==rows.length)return toast('Each item can appear only once on an order.',true);if(!validOrderDates($('#editEvent').value,$('#editDelivery').value,$('#editPickup').value))return;const status=$('#editStatus').value;if(status!=='Draft'&&status!=='Cancelled'){if(!state.editAvailabilityValid)return toast('Check availability before saving order changes.',true);if(!await runOrderAvailability(true,orderId,true))return}const order={event_date_time:new Date($('#editEvent').value).toISOString(),event_address:$('#editAddress').value.trim(),event_city:$('#editCity').value.trim(),delivery_request_date_time:new Date($('#editDelivery').value).toISOString(),pickup_request_date_time:new Date($('#editPickup').value).toISOString(),setup_fee:+$('#editSetup').value||0,delivery_fee:+$('#editDeliveryFee').value||0,discount_amount:+$('#editDiscount').value||0,order_status:status,notes:$('#editNotes').value.trim()};const old=await db.from('order_items').select('item_id,quantity,unit_price').eq('order_id',orderId);const {error}=await db.from('orders').update(order).eq('order_id',orderId);if(error)return toast(error.message,true);const {error:de}=await db.from('order_items').delete().eq('order_id',orderId);if(de)return toast(de.message,true);const lines=rows.map(r=>({order_id:orderId,item_id:+r.itemId,quantity:+r.qty,unit_price:+r.unitPrice}));const {error:ie}=await db.from('order_items').insert(lines);if(ie){if(old.data?.length)await db.from('order_items').insert(old.data.map(x=>({...x,order_id:orderId})));return toast('Order items could not be saved. Original items were restored. '+ie.message,true)}modal.close();toast('Order updated.');await Promise.all([loadDashboard(),loadReceivables(),loadCustomers()])}

async function loadAccounting(){if(!$('#accountingFrom').value)setDefaults();const from=$('#accountingFrom').value,to=$('#accountingTo').value;if(!from||!to)return;if(from>to)return toast('Accounting From date must be on or before To date.',true);const [{data:s,error:se},{data:income,error:ie},{data:expenses,error:ee}]=await Promise.all([db.rpc('get_accounting_summary',{p_from_date:from,p_to_date:to}),db.from('vw_accounting_income').select('*').gte('income_date',from).lte('income_date',to).order('payment_date_time',{ascending:false}),db.from('expenses').select('*').gte('expense_date',from).lte('expense_date',to).order('expense_date',{ascending:false})]);if(se||ie||ee)return toast((se||ie||ee).message,true);const k=Array.isArray(s)?s[0]:s;$('#acctRevenue').textContent=money(k?.collected_revenue);$('#acctExpenses').textContent=money(k?.total_expenses);$('#acctNet').textContent=money(k?.net_cash);$('#acctOutstanding').textContent=money(k?.outstanding_balance);// Consolidate payment-level income records into one row per order.
const grouped=new Map();
for(const x of income){
 const key=String(x.order_id);
 if(!grouped.has(key))grouped.set(key,{...x,revenue:0,latest:null});
 const g=grouped.get(key);
 g.revenue+=Number(x.revenue||0);
 const date=x.payment_date_time||x.income_date;
 if(date&&(!g.latest||String(date)>String(g.latest)))g.latest=date;
}
const rows=[...grouped.values()].sort((a,b)=>String(b.latest||'').localeCompare(String(a.latest||'')));
// Item descriptions are retrieved once per order rather than duplicated per payment.
let itemsByOrder=new Map();
if(rows.length){
 const {data:lines,error:lineError}=await db.from('order_items').select('order_id,quantity,items(item_name)').in('order_id',rows.map(x=>x.order_id));
 if(lineError)return toast(lineError.message,true);
 for(const line of lines||[]){
  const key=String(line.order_id), arr=itemsByOrder.get(key)||[];
  arr.push(`${line.items?.item_name||'Item'} × ${line.quantity}`);
  itemsByOrder.set(key,arr);
 }
}
$('#incomeTable tbody').innerHTML=rows.length?rows.map(x=>`<tr><td>${fmtDate(x.latest||x.income_date)}</td><td>${esc(x.customer_name)}</td><td><button class="text-btn order-open" data-id="${x.order_id}">${esc(x.order_number)}</button></td><td>${(itemsByOrder.get(String(x.order_id))||String(x.items||'').split(/,\s*/)).map(v=>`<div>${esc(v)}</div>`).join('')}</td><td class="income-amount"><strong>${money(x.revenue)}</strong></td></tr>`).join(''):`<tr><td colspan="5" class="empty-state">No income in this date range.</td></tr>`;$('#expenseTable tbody').innerHTML=expenses.length?expenses.map(x=>`<tr><td>${fmtDate(x.expense_date)}</td><td>${esc(x.description)}</td><td>${esc(x.category)}</td><td>${money(x.amount)}</td><td><button class="text-btn expense-edit" data-id="${x.expense_id}">Edit</button> <button class="text-btn expense-delete danger" data-id="${x.expense_id}">Delete</button></td></tr>`).join(''):`<tr><td colspan="5" class="empty-state">No expenses in this date range.</td></tr>`;applyLabels()}
$('#applyAccounting').onclick=loadAccounting;$('#addExpense').onclick=()=>expenseEditor();
function expenseEditor(x={}){showModal(x.expense_id?'Edit Expense':'Add Expense',`<form id="expenseForm" class="modal-grid"><label>Date<input name="expense_date" type="date" required value="${x.expense_date||dateInput(new Date())}"></label><label>Amount<input name="amount" type="number" min=".01" step=".01" required value="${x.amount??''}"></label><label class="wide">Description<input name="description" required value="${esc(x.description)}"></label><label>Category<select name="category">${['Equipment Purchase','Repair / Maintenance','Fuel / Delivery','Advertising','Supplies','Storage','Insurance','Website / Software','Other'].map(c=>`<option ${x.category===c?'selected':''}>${c}</option>`).join('')}</select></label><label class="wide">Notes<textarea name="notes">${esc(x.notes)}</textarea></label><div class="modal-actions wide"><button class="primary" type="submit">Save Expense</button></div></form>`);$('#expenseForm').onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));v.amount=+v.amount;const q=x.expense_id?db.from('expenses').update(v).eq('expense_id',x.expense_id):db.from('expenses').insert(v);const {error}=await q;if(error)return toast(error.message,true);modal.close();toast('Expense saved.');await loadAccounting()}}

async function loadCategories(){const {data,error}=await db.from('partner_categories').select('*').order('display_order').order('category_name');if(error)return toast(error.message,true);state.categories=data||[]}
async function loadPartners(){await loadCategories();const {data,error}=await db.from('partners').select('*,partner_categories(category_name)').order('display_order').order('business_name');if(error)return toast(error.message,true);state.partners=data||[];renderPartners()}
function partnerLogo(p){if(p.logo_storage_path){const {data}=db.storage.from('partner-logos').getPublicUrl(p.logo_storage_path);return data.publicUrl}return p.logo_url||p.image_url||''}
function renderPartners(){const q=$('#partnerSearch').value.toLowerCase();const r=state.partners.filter(p=>`${p.business_name} ${p.partner_categories?.category_name||p.category} ${p.contact_name} ${p.service_areas}`.toLowerCase().includes(q));$('#partnersTable tbody').innerHTML=r.length?r.map(p=>`<tr><td>${partnerLogo(p)?`<img class="partner-logo-thumb" src="${esc(partnerLogo(p))}" alt="">`:'<span class="logo-placeholder">No logo</span>'}</td><td>${esc(p.business_name)}</td><td>${esc(p.partner_categories?.category_name||p.category)}</td><td>${esc(p.phone)}</td><td>${p.featured?'Yes':'No'}</td><td>${p.active?'Yes':'No'}</td><td>${p.display_order}</td><td class="partner-actions"><button class="text-btn partner-edit" data-id="${p.partner_id}">Edit</button></td></tr>`).join(''):`<tr><td colspan="8" class="empty-state">No partners yet.</td></tr>`;applyLabels()}
$('#partnerSearch').oninput=renderPartners;$('#newPartner').onclick=()=>partnerEditor();
function categoryOptions(selected){return state.categories.filter(c=>c.active||String(c.category_id)===String(selected)).map(c=>`<option value="${c.category_id}" ${String(c.category_id)===String(selected)?'selected':''}>${esc(c.category_name)}</option>`).join('')}
function partnerEditor(p={}){showModal(p.partner_id?'Edit Partner':'Add Partner',`<form id="partnerForm" class="modal-grid"><label>Business Name<input name="business_name" required value="${esc(p.business_name)}"></label><label>Category<div class="inline-field"><select name="category_id" required>${categoryOptions(p.category_id)}</select><button type="button" class="secondary" id="addCategory">+ New</button></div></label><label>Contact Name<input name="contact_name" value="${esc(p.contact_name)}"></label><label>Phone<input name="phone" value="${esc(p.phone)}"></label><label>Email<input name="email" type="email" value="${esc(p.email)}"></label><label>Website<input name="website_url" value="${esc(p.website_url)}"></label><label>Instagram<input name="instagram_url" value="${esc(p.instagram_url)}"></label><label>Facebook<input name="facebook_url" value="${esc(p.facebook_url)}"></label><label class="wide">Service Areas<input name="service_areas" value="${esc(p.service_areas)}"></label><label class="wide">Description<textarea name="description">${esc(p.description)}</textarea></label><label class="wide">Logo URL<input name="logo_url" placeholder="https://.../logo.png" value="${esc(p.logo_url)}"></label><label class="wide">Upload Logo<input name="logo_file" type="file" accept="image/*"><small>Uploaded logo takes priority over Logo URL.</small></label><label>Featured<select name="featured"><option value="false" ${!p.featured?'selected':''}>No</option><option value="true" ${p.featured?'selected':''}>Yes</option></select></label><label>Active<select name="active"><option value="true" ${p.active!==false?'selected':''}>Yes</option><option value="false" ${p.active===false?'selected':''}>No</option></select></label><label>Display Order<input name="display_order" type="number" min="0" value="${p.display_order??0}"></label><div class="modal-actions wide"><button class="primary" type="submit">Save Partner</button></div></form>`);$('#addCategory').onclick=()=>categoryEditor();$('#partnerForm').onsubmit=e=>savePartner(e,p)}
function categoryEditor(){showModal('Add Partner Category',`<form id="categoryForm" class="modal-grid"><label class="wide">Category Name<input name="category_name" required></label><div class="modal-actions wide"><button class="primary">Save Category</button></div></form>`);$('#categoryForm').onsubmit=async e=>{e.preventDefault();const name=new FormData(e.target).get('category_name').trim();const {error}=await db.from('partner_categories').insert({category_name:name,display_order:100});if(error)return toast(error.message,true);modal.close();toast('Category added.');await loadCategories()}}
async function savePartner(e,p){e.preventDefault();const fd=new FormData(e.target),file=fd.get('logo_file'),catId=+fd.get('category_id'),cat=state.categories.find(c=>c.category_id===catId);const v={business_name:fd.get('business_name').trim(),category_id:catId,category:cat?.category_name||'Other',contact_name:fd.get('contact_name'),phone:fd.get('phone'),email:fd.get('email'),website_url:fd.get('website_url'),instagram_url:fd.get('instagram_url'),facebook_url:fd.get('facebook_url'),service_areas:fd.get('service_areas'),description:fd.get('description'),logo_url:fd.get('logo_url'),featured:fd.get('featured')==='true',active:fd.get('active')==='true',display_order:+fd.get('display_order')||0};let partnerId=p.partner_id;if(partnerId){const {error}=await db.from('partners').update(v).eq('partner_id',partnerId);if(error)return toast(error.message,true)}else{const {data,error}=await db.from('partners').insert(v).select('partner_id').single();if(error)return toast(error.message,true);partnerId=data.partner_id}if(file&&file.size){const ext=(file.name.split('.').pop()||'jpg').replace(/[^a-z0-9]/gi,'').toLowerCase();const path=`${partnerId}/logo-${Date.now()}.${ext}`;const {error:ue}=await db.storage.from('partner-logos').upload(path,file,{upsert:true});if(ue)return toast(`Partner saved, but logo upload failed: ${ue.message}`,true);if(p.logo_storage_path)await db.storage.from('partner-logos').remove([p.logo_storage_path]);const {error:pe}=await db.from('partners').update({logo_storage_path:path}).eq('partner_id',partnerId);if(pe)return toast(pe.message,true)}modal.close();toast('Partner saved.');await loadPartners()}

// Delegated actions
document.addEventListener('change',e=>{const tr=e.target.closest('tr[data-row-id]');if(!tr)return;const edit=!!tr.closest('#editItems');if(e.target.matches('.line-item'))handleLineChange(edit,tr.dataset.rowId,'item',e.target.value);else if(e.target.matches('.line-qty'))handleLineChange(edit,tr.dataset.rowId,'qty',e.target.value);else if(e.target.matches('.line-price'))handleLineChange(edit,tr.dataset.rowId,'price',e.target.value)});
document.addEventListener('input',e=>{const tr=e.target.closest('tr[data-row-id]');if(!tr)return;const edit=!!tr.closest('#editItems');const line=getLine(edit,tr.dataset.rowId);if(!line)return;if(e.target.matches('.line-qty')){const n=parseInt(e.target.value,10);if(Number.isFinite(n)&&n>=1)line.qty=n}else if(e.target.matches('.line-price')){const n=Number(e.target.value);if(Number.isFinite(n)&&n>=0)line.unitPrice=n}else return;recalcOrder(edit);invalidateAvailability(edit)});
document.addEventListener('click',async e=>{
 const lr=e.target.closest('.line-remove');if(lr){e.preventDefault();e.stopPropagation();const tr=lr.closest('tr');if(tr)return removeOrderLine(!!tr.closest('#editItems'),tr.dataset.rowId);}
 const ce=e.target.closest('.customer-edit');if(ce)return customerEditor(state.customers.find(c=>String(c.customer_id)===ce.dataset.id));
 const cn=e.target.closest('.customer-new-order');if(cn)return go('neworder',cn.dataset.id);
 const co=e.target.closest('.customer-orders');if(co){const {data,error}=await db.from('vw_order_financials').select('*').eq('customer_id',co.dataset.id).order('event_date_time',{ascending:false});if(error)return toast(error.message,true);showModal('Customer Orders',data.length?`<div class="table-wrap"><table class="customer-orders-table"><thead><tr><th>Event</th><th>Order</th><th>Total</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>${data.map(o=>`<tr><td>${fmt(o.event_date_time)}</td><td><button class="text-btn order-open" data-id="${o.order_id}">${esc(o.order_number)}</button></td><td>${money(o.total_amount)}</td><td>${money(o.amount_pending)}</td><td>${esc(o.pickup_status==='Picked Up'?'Picked Up':o.order_status)}</td><td>${o.pickup_status==='Picked Up'?'<span class="locked-note">View only</span>':`<button class="text-btn order-edit-full" data-id="${o.order_id}">Edit</button>`}</td></tr>`).join('')}</tbody></table></div>`:'<p>No orders.</p>',true);applyLabels(mc);return}
 const cp=e.target.closest('.customer-payments');if(cp)return paymentManager(cp.dataset.id);
 const ie=e.target.closest('.item-edit');if(ie)return itemEditor(state.items.find(i=>String(i.item_id)===ie.dataset.id));
 const pe=e.target.closest('.partner-edit');if(pe)return partnerEditor(state.partners.find(p=>String(p.partner_id)===pe.dataset.id));
 const po=e.target.closest('.print-order');if(po){const oldTitle=document.title;const clean=v=>String(v||'').replace(/[\\/:*?\"<>|]+/g,' ').replace(/\s+/g,' ').trim();document.title=`${clean(po.dataset.customerName)} - ${clean(po.dataset.orderNumber)}`;const restore=()=>{document.title=oldTitle;window.removeEventListener('afterprint',restore)};window.addEventListener('afterprint',restore);window.print();setTimeout(restore,1500);return}
 const oo=e.target.closest('.order-open');if(oo)return openOrder(+oo.dataset.id);
 const oed=e.target.closest('.order-edit-full');if(oed)return editOrder(+oed.dataset.id);
 const op=e.target.closest('.order-add-payment,.row-payment');if(op){modal.close();return paymentManager(op.dataset.customer,op.dataset.id)}
 const pn=e.target.closest('.pay-new');if(pn)return paymentForm(+pn.dataset.id);
 const ped=e.target.closest('.pay-edit');if(ped){const {data,error}=await db.from('payments').select('*').eq('payment_id',ped.dataset.id).single();if(error)return toast(error.message,true);return paymentForm(+ped.dataset.order,data)}
 const xe=e.target.closest('.expense-edit');if(xe){const {data,error}=await db.from('expenses').select('*').eq('expense_id',xe.dataset.id).single();if(error)return toast(error.message,true);return expenseEditor(data)}
 const xd=e.target.closest('.expense-delete');if(xd){if(!confirm('Delete this expense?'))return;const {error}=await db.from('expenses').delete().eq('expense_id',xd.dataset.id);if(error)return toast(error.message,true);toast('Expense deleted.');return loadAccounting()}
 const undo=e.target.closest('.v36-undo');
 if(undo){
  if(undo.disabled)return;
  const order=state.orders.find(o=>String(o.order_id)===String(undo.dataset.id));
  if(!order)return toast('Order not found. Refresh and retry.',true);
  const pickup=undo.dataset.action==='undo_pickup';
  const actionLabel=pickup?'Undo Pickup':'Undo Delivery';
  if(!confirm(`ADMIN CORRECTION — LIVE DATABASE\n\n${actionLabel} for ${order.order_number} — ${order.customer_name}?\n\n${pickup?'This will restore the inventory reservation, if sufficient inventory remains.':'This clears the actual delivery timestamp.'}\n\nThis action will be audited.`))return;
  undo.disabled=true;undo.textContent='Checking…';
  try{
   const {error}=await db.rpc('sumee_admin_undo_fulfillment',{p_order_id:Number(order.order_id),p_action:undo.dataset.action});
   if(error)throw error;
   toast(`${actionLabel} completed for ${order.order_number}.`);
   state.newAvailabilityValid=false;state.editAvailabilityValid=false;
   await loadDashboard();
  }catch(error){toast(error.message||'Unable to undo fulfillment.',true);undo.disabled=false;undo.textContent=actionLabel;}
  return;
 }
 const f=e.target.closest('.fulfill');
 if(f){
  if(f.disabled)return;
  const order=state.orders.find(o=>String(o.order_id)===String(f.dataset.id));
  if(!order)return toast('Order not found. Refresh and retry.',true);
  const isDelivery=f.dataset.type==='delivery';
  if(order.order_status!=='Confirmed')return toast('Only confirmed orders can be fulfilled.',true);
  if(isDelivery && (order.delivery_status==='Delivered'||order.pickup_status==='Picked Up'))return toast('This delivery is already complete.',true);
  if(!isDelivery && (order.delivery_status!=='Delivered'||order.pickup_status==='Picked Up'))return toast('Mark Delivered before Mark Picked Up.',true);
  const verb=isDelivery?'Delivered':'Picked Up';
  if(!confirm(`LIVE DATABASE CHANGE: Mark order ${order.order_number} for ${order.customer_name} as ${verb}? ${isDelivery?'':'This releases its inventory reservation immediately.'}`))return;
  f.disabled=true;f.textContent='Saving…';
  try{
   const {error}=await db.rpc('sumee_mark_fulfillment',{p_order_id:Number(order.order_id),p_action:isDelivery?'delivered':'picked_up'});
   if(error)throw error;
   toast(`Order ${order.order_number} marked ${verb}.`);
   state.newAvailabilityValid=false;state.editAvailabilityValid=false;
   await loadDashboard();
  }catch(error){toast(error.message||'Unable to update fulfillment.',true);f.disabled=false;f.textContent=`Mark ${verb}`;}
  return;
 }

});
function applyLabels(root=document){root.querySelectorAll('table').forEach(t=>{const h=$$('thead th',t);t.querySelectorAll('tbody tr').forEach(r=>[...r.children].forEach((c,i)=>{if(c.tagName==='TD')c.dataset.label=h[i]?.textContent.trim()||''}))})}
boot();
})();
