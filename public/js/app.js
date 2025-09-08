
async function api(url, options = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  if (!res.ok) { let t='Error'; try{ t = await res.text(); }catch{}; console.error(t); throw new Error(t); }
  const ct = res.headers.get('content-type')||'';
  return ct.includes('application/json') ? res.json() : res.text();
}
function computeTimeCategoryClient() {
  const hr = new Date().getHours();
  if (hr >= 5 && hr < 11) return 'Breakfast';
  if (hr >= 11 && hr < 16) return 'Lunch';
  if (hr >= 16 && hr < 19) return 'Snacks';
  return 'Dinner';
}
function overlaps(aStart, aEnd, bStart, bEnd){
  return (new Date(aStart) <= new Date(bEnd)) && (new Date(bStart) <= new Date(aEnd));
}
function availableRoomsForDates(rooms, bookings, checkIn, checkOut, excludeBookingId=null){
  if(!checkIn || !checkOut) return rooms.slice();
  const blocked = new Set();
  bookings.forEach(b=>{
    if (['cancelled','checked_out'].includes(b.status)) return;
    if (excludeBookingId && b.id===excludeBookingId) return;
    if (overlaps(checkIn, checkOut, b.checkIn, b.checkOut)) blocked.add(b.roomId);
  });
  return rooms.filter(r=> !blocked.has(r.id));
}
function availableGuestsForDates(guests, bookings, checkIn, checkOut, excludeBookingId=null){
  const blocked = new Set();
  function ov(aStart, aEnd, bStart, bEnd){
    return (new Date(aStart) <= new Date(bEnd)) && (new Date(bStart) <= new Date(aEnd));
  }
  bookings.forEach(b=>{
    if (['cancelled','checked_out'].includes(b.status)) return;
    if (excludeBookingId && b.id===excludeBookingId) return;
    if (!checkIn || !checkOut) return;
    if (ov(checkIn, checkOut, b.checkIn, b.checkOut)){
      [b.guestId, ...(b.occupants||[]).map(o=>o.guestId)].forEach(id=> blocked.add(id));
    }
  });
  return guests.filter(g=> g.isPresent && !blocked.has(g.id));
}

function toggleSection(id, headerEl){
  const el = document.getElementById(id);
  if (!el) return;

  const visible = el.style.display !== 'none';
  el.style.display = visible ? 'none' : 'block';

  // Flip arrow ▼ ▲
  if (headerEl){
    headerEl.textContent = headerEl.textContent.replace(visible ? '▲' : '▼', visible ? '▼' : '▲');
  }
}


// Guests
let editingGuestId = null;
async function addGuest(e){ e.preventDefault(); const f=e.target;
  const payload={ name:f.name.value.trim(), phone:f.phone.value.trim(), idType:f.idType.value.trim(), idNumber:f.idNumber.value.trim(), isPresent: f.isPresent.checked };
  if (editingGuestId) { await api('/api/guests/'+editingGuestId,{method:'PUT', body:JSON.stringify(payload)}); editingGuestId=null; f.querySelector('button[type=submit]').textContent='Save Guest'; }
  else { await api('/api/guests',{method:'POST', body:JSON.stringify(payload)}); }
  f.reset(); loadGuests();
}
async function loadGuests(){ const tbody=document.querySelector('#guests-tbody'); if(!tbody)return;
  const q=document.querySelector('#guest-search')?.value||'';
  const data=await api('/api/guests?q='+encodeURIComponent(q));
  tbody.innerHTML=data.map(g=>`<tr>
    <td>${g.name}</td><td>${g.phone}</td><td>${g.idType||''}</td><td>${g.idNumber||''}</td>
    <td><label class="note"><input type="checkbox" ${g.isPresent?'checked':''} onchange="togglePresent('${g.id}', this.checked)" /> Present</label></td>
    <td class="table-actions"><button class="btn" onclick="editGuest('${g.id}')">Edit</button><button class="btn danger" onclick="delGuest('${g.id}')">Delete</button></td>
  </tr>`).join('') || '<tr><td colspan="6">No guests yet.</td></tr>';
}
async function editGuest(id){ const list=await api('/api/guests'); const g=list.find(x=>x.id===id); if(!g)return;
  const f=document.querySelector('#guest-form'); editingGuestId=id;
  f.name.value=g.name; f.phone.value=g.phone; f.idType.value=g.idType||'Aadhaar'; f.idNumber.value=g.idNumber||''; f.isPresent.checked=!!g.isPresent;
  f.querySelector('button[type=submit]').textContent='Update Guest';
}
async function delGuest(id){ await api('/api/guests/'+id,{method:'DELETE'}); loadGuests(); }
async function togglePresent(id, val){ await api('/api/guests/'+id,{method:'PUT', body:JSON.stringify({ isPresent: !!val })}); }
// Rooms
let editingRoomId = null;
async function addRoom(e){ e.preventDefault(); const f=e.target;
  const payload={ number:f.number.value.trim(), type:f.type.value.trim(), rate:f.rate.value };
  payload.status = (f.status && f.status.value) ? f.status.value : 'available';
  if (editingRoomId) { await api('/api/rooms/'+editingRoomId,{method:'PUT', body:JSON.stringify(payload)}); editingRoomId=null; f.querySelector('button[type=submit]').textContent='Save Room'; }
  else { await api('/api/rooms',{method:'POST', body:JSON.stringify(payload)}); }
  f.reset(); loadRooms();
}

async function editRoom(id){ const data=await api('/api/rooms'); const r=data.find(x=>x.id===id); if(!r)return;
  const f=document.querySelector('#room-form'); editingRoomId=id;
  f.number.value=r.number; f.type.value=r.type; f.rate.value=r.rate;
  if (f.status) { f.status.value = (r.status || 'available'); } f.querySelector('button[type=submit]').textContent='Update Room';
}
async function toggleMaintenance(id, currentStatus){
  const newStatus = currentStatus === 'under_maintenance' ? 'available' : 'under_maintenance';
  await api('/api/rooms/'+id, {
    method: 'PUT',
    body: JSON.stringify({ status: newStatus })
  });
  loadRooms();
}


async function delRoom(id){ await api('/api/rooms/'+id,{method:'DELETE'}); loadRooms(); }
// Bookings
let mealsFilter = 'all';
function setMealsFilter(val){ mealsFilter = val; document.querySelectorAll('[data-meals-filter]')?.forEach(b=>b.classList.toggle('active', b.dataset.mealsFilter===val)); loadBookings(); }

let editingBookingId = null;
function occupantRow(guests, val){ return `<div class="row occ-row">
  <div><label class="label">Guest</label><select class="input occ-guest">${guests.map(g=>`<option value="${g.id}" ${val&&val.guestId===g.id?'selected':''}>${g.name} (${g.phone})</option>`).join('')}</select></div>
  <div><label class="label">Age</label><input class="input occ-age" type="number" min="0" value="${val?val.age:0}" /></div>
  <div style="display:flex;align-items:flex-end;"><button class="btn danger" type="button" onclick="this.closest('.occ-row').remove()">Remove</button></div>
</div>`; }
async function hydrateBookingForm(){
  const guests=await api('/api/guests'); const bookings=await api('/api/bookings'); const rooms=await api('/api/rooms');
  const sg=document.querySelector('#booking-guest'); const sr=document.querySelector('#booking-room');
  const ci=document.querySelector('input[name=checkIn]'); const co=document.querySelector('input[name=checkOut]');

  // Default dates: today -> tomorrow
  const today = new Date(); const tomorrow = new Date(Date.now()+24*60*60*1000);
  const fmt = d => d.toISOString().slice(0,10);
  if (ci && !ci.value) ci.value = fmt(today);
  if (co && !co.value) co.value = fmt(tomorrow);

  function renderGuests(){
    const list = availableGuestsForDates(guests, bookings, ci?.value, co?.value, editingBookingId);
    if (sg) {
      const prev = sg.value;
      sg.innerHTML=list.map(g=>`<option value="${g.id}">${g.name} (${g.phone})</option>`).join('');
      if (prev && list.find(x=>x.id===prev)) sg.value = prev;
    }
    // Also refresh occupant rows dropdowns
    document.querySelectorAll('.occ-guest').forEach(sel=>{
      const prev = sel.value;
      sel.innerHTML=list.map(g=>`<option value="${g.id}" ${g.id===prev?'selected':''}>${g.name} (${g.phone})</option>`).join('');
    });
  }
  
 function renderRooms(){
  const checkIn = ci?.value;
  const checkOut = co?.value;

  // Get rooms that are free in the date range
  let list = availableRoomsForDates(rooms, bookings, checkIn, checkOut, editingBookingId);

  // 🔴 Filter out under maintenance rooms
  list = list.filter(r => r.status !== 'under_maintenance');

  // If editing, keep the original room in list even if under maintenance
  if (editingBookingId){
    const b = bookings.find(x=>x.id===editingBookingId);
    const r = b && rooms.find(rr=>rr.id===b.roomId);
    if (r && !list.find(x=>x.id===r.id)) list = [r, ...list];
  }

  if (sr) {
    const prev = sr.value;
    sr.innerHTML = list.map(r=>
      `<option value="${r.id}">#${r.number} — ${r.type} — ₹${r.rate}</option>`
    ).join('');
    if (prev && list.find(x=>x.id===prev)) sr.value = prev;
  }
}


  renderGuests();
  renderRooms();
  ci&&ci.addEventListener('change', ()=>{ renderGuests(); renderRooms(); });
  co&&co.addEventListener('change', ()=>{ renderGuests(); renderRooms(); });

  const present = availableGuestsForDates(guests, bookings, ci?.value, co?.value, editingBookingId);
  const occWrap=document.querySelector('#occupants'); if(occWrap){ 
    occWrap.innerHTML=occupantRow(present);
    document.querySelector('#add-occupant').onclick=()=>{ occWrap.insertAdjacentHTML('beforeend', occupantRow(present)); };
  }
}
async function addBooking(e){ e.preventDefault(); const f=e.target;
  const occ=[...document.querySelectorAll('.occ-row')].map(row=>({ guestId: row.querySelector('.occ-guest').value, age: Number(row.querySelector('.occ-age').value||0) }));
  const payload={ guestId:f.guestId.value, roomId:f.roomId.value, checkIn:f.checkIn.value, checkOut:f.checkOut.value, checkInTime:f.checkInTime?.value||null, checkOutTime:f.checkOutTime?.value||null, status:f.status.value, occupants: occ,
    mealsOptIn: !!f.mealsOptIn?.checked };
  if (editingBookingId) { await api('/api/bookings/'+editingBookingId,{method:'PUT', body:JSON.stringify(payload)}); editingBookingId=null; f.querySelector('button[type=submit]').textContent='Save Booking'; }
  else { await api('/api/bookings',{method:'POST', body:JSON.stringify(payload)}); }
  f.reset(); loadBookings(); hydrateBookingForm();
}


async function loadBookings(){

  // Meals filter chip
  const filterBar = document.querySelector('#meals-filter-bar');
  if (filterBar && !filterBar.dataset.initialized) {
    filterBar.innerHTML = `
      <div class="chip" data-val="all">All</div>
      <div class="chip" data-val="yes">Meals: Yes</div>
      <div class="chip" data-val="no">Meals: No</div>
    `;

    filterBar.querySelectorAll('.chip').forEach(c=>{
      c.onclick = () => {
        mealsFilter = c.dataset.val;   // 🔴 use global mealsFilter, not a local var
        filterBar.querySelectorAll('.chip').forEach(btn =>
          btn.classList.toggle('active', btn === c)
        );
        loadBookings();
      };
    });

    filterBar.dataset.initialized = "true"; // prevents re-adding buttons on every call
  }

  function applyMealsFilter(list){
    if (mealsFilter === 'yes') return list.filter(b => !!b.mealsOptIn);
    if (mealsFilter === 'no')  return list.filter(b => !b.mealsOptIn);
    return list;
  }

  const bookings = await api('/api/bookings');
  const guests   = await api('/api/guests');
  const rooms    = await api('/api/rooms');

  const mapRow = (b) => {
    const g = guests.find(x=>x.id===b.guestId);
    const r = rooms.find(rm=>rm.id===b.roomId);
    const occ = (b.occupants||[]).map(o=>{
      const gg = guests.find(z=>z.id===o.guestId);
      return gg ? `${gg.name} (${gg.phone}) age ${o.age}` : `${o.guestId} age ${o.age}`;
    }).join('<br>');

    return `<tr>
      <td>${g?g.name+' ('+g.phone+')':'-'}</td>
      <td>${r?'#'+r.number:'-'}</td>
      <td>${b.mealsOptIn ? 'Yes' : 'No'}</td>
      <td>${b.checkIn} ${b.checkInTime||''} → ${b.checkOut} ${b.checkOutTime||''}</td>
      <td>${occ||'-'}</td>
      <td><span class="badge ${b.status==='checked_in'?'green':b.status==='booked'?'gray':'red'}">${b.status}</span></td>
      <td class="table-actions">
        ${b.status === 'checked_out' ? '' : `
          <button class="btn" onclick="startEditBooking('${b.id}')">Edit</button>
          <button class="btn warn" onclick="updateBookingStatus('${b.id}','checked_in')">Check-in</button>
          <button class="btn secondary" onclick="updateBookingStatus('${b.id}','checked_out')">Check-out</button>
          <button class="btn danger" onclick="delBooking('${b.id}')">Delete</button>
        `}
      </td>
    </tr>`;
  };

  const tBooked = document.querySelector('#bookings-tbody-booked');
  const tIn     = document.querySelector('#bookings-tbody-in');
  const tOut    = document.querySelector('#bookings-tbody-out');
  const tCancel = document.querySelector('#bookings-tbody-cancel');

  if (tBooked) tBooked.innerHTML = applyMealsFilter(bookings.filter(b=>b.status==='booked')).map(mapRow).join('') || '<tr><td colspan="6">No booked.</td></tr>';
  if (tIn)     tIn.innerHTML     = applyMealsFilter(bookings.filter(b=>b.status==='checked_in')).map(mapRow).join('') || '<tr><td colspan="6">No checked-in.</td></tr>';
  if (tOut)    tOut.innerHTML    = applyMealsFilter(bookings.filter(b=>b.status==='checked_out')).map(mapRow).join('') || '<tr><td colspan="6">No checked-out.</td></tr>';
  if (tCancel) tCancel.innerHTML = applyMealsFilter(bookings.filter(b=>b.status==='cancelled')).map(mapRow).join('') || '<tr><td colspan="6">No cancelled.</td></tr>';
}

async function startEditBooking(id){ const bookings=await api('/api/bookings'); const b=bookings.find(x=>x.id===id); if(!b)return;
  editingBookingId=id; const f=document.querySelector('#booking-form'); f.guestId.value=b.guestId; f.roomId.value=b.roomId; f.checkIn.value=b.checkIn; f.checkOut.value=b.checkOut; if(b.checkInTime) f.checkInTime.value=b.checkInTime; if(b.checkOutTime) f.checkOutTime.value=b.checkOutTime; f.status.value=b.status;
  if (f.mealsOptIn) f.mealsOptIn.checked=!!b.mealsOptIn;
  if(f.mealsOptIn) f.mealsOptIn.checked=!!b.mealsOptIn;
  const guests=await api('/api/guests'); const presentGuests=guests.filter(g=>g.isPresent); const occWrap=document.querySelector('#occupants'); if(occWrap){ occWrap.innerHTML=''; (b.occupants||[]).forEach(o=> occWrap.insertAdjacentHTML('beforeend', occupantRow(presentGuests, o))); }
  f.querySelector('button[type=submit]').textContent='Update Booking';
}
async function updateBookingStatus(id, status){ if(status==='checked_out'){ const res=await api('/api/bookings/'+id+'/checkout',{method:'POST'});
    if(res?.invoiceId){ if(confirm('Checked out. Open invoice?')){ location.href='/invoice/'+res.invoiceId; return; } } }
  else { await api('/api/bookings/'+id,{method:'PUT', body:JSON.stringify({status})}); } loadBookings(); }
async function delBooking(id){ await api('/api/bookings/'+id,{method:'DELETE'}); loadBookings(); }
// Meals
let editingMealId = null;
async function addMeal(e){ e.preventDefault(); const f=e.target;
  const payload={ name:f.name.value.trim(), category:f.category.value, price:f.price.value, available:f.available.checked, stock:f.stock.value };
  if (editingMealId) { await api('/api/meals/'+editingMealId,{method:'PUT', body:JSON.stringify(payload)}); editingMealId=null; f.querySelector('button[type=submit]').textContent='Save Meal'; }
  else { await api('/api/meals',{method:'POST', body:JSON.stringify(payload)}); }
  f.reset(); loadMeals();
}
async function toggleMeal(id,checked){ await api('/api/meals/'+id,{method:'PUT', body:JSON.stringify({available:!!checked})}); loadMeals(); }
async function loadMeals(){
  const cats=['Breakfast','Lunch','Snacks','Dinner','Beverages'];

  if (document.querySelector('#meals-tbody-Breakfast')){
    // When you have separate tables by category
    for (const c of cats){
      const data = await api('/api/meals?category='+encodeURIComponent(c));
      const tbody = document.querySelector('#meals-tbody-'+c);
      if (!tbody) continue;

      tbody.innerHTML = data.map(m=>`
        <tr>
          <td>${m.name}</td>
          <td>${m.category}</td>
          <td>₹ ${Number(m.price).toFixed(2)}</td>
          <td>${m.stock ?? 0}</td>   <!-- ✅ Stock column -->
          <td>
            <label class="note">
              <input type="checkbox" ${m.available?'checked':''}
                     onchange="toggleMeal('${m.id}', this.checked)" /> Available
            </label>
          </td>
          <td class="table-actions">
            <button class="btn warn" onclick="editMeal('${m.id}')">Edit</button>
            <button class="btn danger" onclick="delMeal('${m.id}')">Delete</button>
          </td>
        </tr>`).join('') || `<tr><td colspan="6">No ${c} items.</td></tr>`;
    }

  } else {
    // When you have a single meals table
    const tbody = document.querySelector('#meals-tbody');
    if (!tbody) return;

    const data = await api('/api/meals');
    tbody.innerHTML = data.map(m=>`
      <tr>
        <td>${m.name}</td>
        <td>${m.category}</td>
        <td>₹ ${Number(m.price).toFixed(2)}</td>
        <td>${m.stock ?? 0}</td>   <!-- ✅ Stock column -->
        <td>
          <label class="note">
            <input type="checkbox" ${m.available?'checked':''}
                   onchange="toggleMeal('${m.id}', this.checked)" /> Available
          </label>
        </td>
        <td class="table-actions">
          <button class="btn warn" onclick="editMeal('${m.id}')">Edit</button>
          <button class="btn danger" onclick="delMeal('${m.id}')">Delete</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="6">No meals found.</td></tr>';
  }
}

async function editMeal(id){ const list=await api('/api/meals'); const m=list.find(x=>x.id===id); if(!m)return;
  const f=document.querySelector('#meal-form'); editingMealId=id;
  f.name.value=m.name; f.category.value=m.category; f.price.value=m.price; f.available.checked=!!m.available;
  f.stock.value=m.stock||0;
  f.querySelector('button[type=submit]').textContent='Update Meal';
}
async function delMeal(id){ await api('/api/meals/'+id,{method:'DELETE'}); loadMeals(); }
// Meal orders
// Meal orders
function addItemToOrder(mealId, name, price){
  const qtyInput = document.querySelector(`#qty-${mealId}`);
  const qty = Number(qtyInput?.value || 1);

  const mealsCache = window.mealsCache || [];
  const meal = mealsCache.find(m => m.id === mealId);
  const stock = meal ? meal.stock : Infinity;

  const existing = currentOrder.find(x => x.mealId === mealId);
  const currentQty = existing ? existing.qty : 0;

  if(currentQty + qty > stock){
    alert(`⚠️ Stock is only ${stock}. You cannot order more.`);
    return;
  }

  if(existing) existing.qty += qty; 
  else currentOrder.push({ mealId, name, price:Number(price), qty });

  renderCurrentOrder();
}

let currentOrder = [];
let editingOrderId = null;

function removeItem(mealId){
  currentOrder = currentOrder.filter(i => i.mealId !== mealId);
  renderCurrentOrder();
}

function renderCurrentOrder(){
  const wrap=document.querySelector('#order-wrap'); if(!wrap)return;
  const total=currentOrder.reduce((s,i)=>s+(i.price*i.qty),0);
  wrap.innerHTML=`<table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Line</th><th></th></tr></thead>
  <tbody>${currentOrder.map(i=>`<tr><td>${i.name}</td><td>${i.qty}</td><td>₹ ${i.price.toFixed(2)}</td><td>₹ ${(i.price*i.qty).toFixed(2)}</td><td><button class="btn danger" type="button" onclick="removeItem('${i.mealId}')">Remove</button></td></tr>`).join('')}</tbody></table>
  <div class="hr"></div><div class="stat"><div class="num">₹ ${total.toFixed(2)}</div><div class="lbl">Total</div></div>`;
}
async function hydrateMealBooking(){
  const bookings=await api('/api/bookings'); const active=bookings.filter(b=>b.status==='checked_in' && !!b.mealsOptIn);
  const rooms=await api('/api/rooms');
  const activeRooms = active.map(b=>({ bookingId:b.id, room: rooms.find(r=>r.id===b.roomId) }));
  const sel=document.querySelector('#room-number-select'); if(sel){
    sel.innerHTML = '<option value="">-- Select Room --</option>' +
      activeRooms.map(x=>`<option value="${x.room?x.room.number:''}" data-booking-id="${x.bookingId}">#${x.room?x.room.number:''} — ${x.room?x.room.type:''}</option>`).join('');
  }
  let cat; try{ const t=await api('/api/time-category'); cat=t.category; }catch{ cat=computeTimeCategoryClient(); }
  document.querySelector('#meal-category-label').textContent=cat;
  const meals=await api('/api/meals?onlyAvailable=true&category='+encodeURIComponent(cat));
  window.mealsCache = meals;
  const list=document.querySelector('#meals-list'); if(list){
    list.innerHTML=meals.map(m=>`<div class="card"><div class="stat" style="justify-content:space-between;">
      <div><div style="font-weight:700">${m.name}</div><div class="note">${m.category} — Stock: ${m.stock}</div></div>
      <div>₹ ${Number(m.price).toFixed(2)}</div></div>
      <div class="row" style="margin-top:8px;"><input class="input" type="number" id="qty-${m.id}" min="1" value="1"/>
      <button type="button" class="btn" onclick="addItemToOrder('${m.id}','${m.name.replace("'", "\\'")}', ${Number(m.price)})">Add</button></div></div>`).join('');
  }
  renderCurrentOrder(); loadOrdersTables();
}
function findActiveBookingByRoomNumber(roomNumber, bookings, rooms){
  const active = bookings.filter(b=>b.status==='checked_in');
  for (const b of active){
    const r = rooms.find(x=>x.id===b.roomId);
    if (r && r.number === roomNumber) return b.id;
  }
  return null;
}
async function loadOrdersTables(){
  const bookings=await api('/api/bookings'); const rooms=await api('/api/rooms'); const guests=await api('/api/guests'); const meals=await api('/api/meals');
  const orders=await api('/api/meal-bookings');
  const pendingT=document.querySelector('#pending-orders-tbody');
  const deliveredT=document.querySelector('#delivered-orders-tbody');
  const historyT=document.querySelector('#history-orders-tbody');

  function roomGuestLabel(bookingId){
    const b=bookings.find(x=>x.id===bookingId); if(!b) return '-';
    const r=rooms.find(x=>x.id===b.roomId); const g=guests.find(x=>x.id===b.guestId);
    const occ=(b.occupants||[]).map(o=>{ const gg=guests.find(z=>z.id===o.guestId); return gg?`${gg.name} (${gg.phone})`:o.guestId; }).join(', ');
    return `#${r?r.number:'?'} — ${g?g.name:''}${occ? ' + '+occ: ''}`;
  }
  function amountOf(order){
    return order.items.reduce((sum,it)=>{ const m=meals.find(mm=>mm.id===it.mealId); return sum + (m? Number(m.price)*Number(it.qty):0)},0);
  }

  const pending = orders.filter(o=>!o.delivered && bookings.find(b=>b.id===o.bookingId && b.status==='checked_in'));
  const delivered = orders.filter(o=>o.delivered && bookings.find(b=>b.id===o.bookingId && b.status==='checked_in'));
  const history = orders.filter(o=> bookings.find(b=>b.id===o.bookingId && b.status==='checked_out'));

  if (pendingT) pendingT.innerHTML=pending.map(o=>`
    <tr><td>${o.id}${o.tag? ' ('+o.tag+')':''}</td><td>${o.date}</td><td>${roomGuestLabel(o.bookingId)}</td>
    <td>${o.items.map(it=>{ const m=meals.find(mm=>mm.id===it.mealId); return `${m?m.name:it.mealId} × ${it.qty}`; }).join(', ')}</td>
    <td>₹ ${amountOf(o).toFixed(2)}</td>
    <td><input type="checkbox" onchange="toggleDelivered('${o.id}', this.checked)" /></td>
    <td class="table-actions">
      <button class="btn warn" onclick="editOrder('${o.id}')">Edit</button>
      <button class="btn danger" onclick="deleteOrder('${o.id}')">Delete</button>
    </td></tr>`).join('') || '<tr><td colspan="7">No pending orders.</td></tr>';

  if (deliveredT) deliveredT.innerHTML=delivered.map(o=>`
    <tr><td>${o.id}${o.tag? ' ('+o.tag+')':''}</td><td>${o.date}</td><td>${roomGuestLabel(o.bookingId)}</td>
    <td>${o.items.map(it=>{ const m=meals.find(mm=>mm.id===it.mealId); return `${m?m.name:it.mealId} × ${it.qty}`; }).join(', ')}</td>
    <td>₹ ${amountOf(o).toFixed(2)}</td>
    <td class="table-actions">
      <button class="btn" onclick="location.href='/invoice/preview/'+o.bookingId">Invoice</button>
    </td></tr>`).join('') || '<tr><td colspan="6">No delivered orders.</td></tr>';

  if (historyT) historyT.innerHTML=history.map(o=>`
    <tr><td>${o.id}${o.tag? ' ('+o.tag+')':''}</td><td>${o.date}</td><td>${roomGuestLabel(o.bookingId)}</td>
    <td>${o.items.map(it=>{ const m=meals.find(mm=>mm.id===it.mealId); return `${m?m.name:it.mealId} × ${it.qty}`; }).join(', ')}</td>
    <td>₹ ${amountOf(o).toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="5">No history yet.</td></tr>';
}
async function toggleDelivered(id, val){ await api('/api/meal-bookings/'+id,{method:'PUT', body:JSON.stringify({ delivered: !!val })}); loadOrdersTables(); }
async function deleteOrder(id){ await api('/api/meal-bookings/'+id,{method:'DELETE'}); loadOrdersTables(); }
async function editOrder(id){
  const orders=await api('/api/meal-bookings'); const o=orders.find(x=>x.id===id); if(!o)return;
  const meals=await api('/api/meals'); currentOrder=[]; o.items.forEach(it=>{
    const m=meals.find(mm=>mm.id===it.mealId); if(m) currentOrder.push({ mealId: it.mealId, name:m.name, price:Number(m.price), qty:Number(it.qty)});
  }); renderCurrentOrder(); editingOrderId=id;
  document.querySelector('#place-order-btn').textContent='Update Order';
  const bookings=await api('/api/bookings'); const rooms=await api('/api/rooms'); const b=bookings.find(x=>x.id===o.bookingId); const r=b?rooms.find(rr=>rr.id===b.roomId):null;
  if (r) document.querySelector('#room-number-input').value = r.number;
}
async function submitMealOrder(e){ e.preventDefault();
  const rn=document.querySelector('#room-number-select')?.value.trim();
  const bookings=await api('/api/bookings'); const rooms=await api('/api/rooms');
  const bookingId=findActiveBookingByRoomNumber(rn, bookings, rooms);
  const items=currentOrder.map(i=>({ mealId:i.mealId, qty:i.qty }));
  const custom=document.querySelector('#order-tag')?.value.trim();
  if(!bookingId){ alert('Enter a valid occupied room number.'); return; }
  if(items.length===0){ alert('Add at least one item.'); return; }
  if (editingOrderId){ await api('/api/meal-bookings/'+editingOrderId,{method:'PUT', body:JSON.stringify({ items, tag: custom||null, bookingId })}); editingOrderId=null; document.querySelector('#place-order-btn').textContent='Place Order'; }
  else {
    try {
      await api('/api/meal-bookings',{method:'POST', body:JSON.stringify({ bookingId, items, tag: custom||null })});
    } catch(e){
      alert(e.message || "Error placing order");
      return;
    }
  }
  currentOrder=[]; renderCurrentOrder(); loadOrdersTables(); alert('Saved.');
}
// Reports


// Reports Dashboard
async function loadReports(range){
  const bookings = await api('/api/bookings');
  const guests = await api('/api/guests');
  const rooms = await api('/api/rooms');
  const meals = await api('/api/meals');
  const orders = await api('/api/meal-bookings');

  // Filter by range (simple demo: no filtering logic yet, can be extended)
  const filteredBookings = bookings;
  const filteredOrders = orders;

  // Totals
  const totals = {
    bookings: filteredBookings.length,
    guests: guests.length,
    nights: filteredBookings.length, // replace with nights calculation if available
    orders: filteredOrders.length,
    revenueRooms: filteredBookings.reduce((s,b)=>s+(b.roomTotal||0),0),
    revenueMeals: filteredOrders.reduce((s,o)=>s+o.items.reduce((ss,it)=>{
      const m=meals.find(mm=>mm.id===it.mealId); return ss+(m? m.price*it.qty:0);
    },0),0)
  };
  totals.revenueTotal = totals.revenueRooms + totals.revenueMeals;

  renderSummaryCards(totals);
  renderRevenueTrend(filteredOrders, meals);
  renderRevenueSplit(totals);
  renderMealsCategory(filteredOrders, meals);
  renderMealsOptIn(filteredBookings);
  renderLedger(filteredBookings, guests, rooms, meals, filteredOrders);
}

function renderSummaryCards(t){
  const wrap=document.querySelector('#reports-summary');
  if(!wrap)return;
  wrap.innerHTML=`
    <div class="col-2 card stat"><div class="num">${t.bookings}</div><div class="lbl">Bookings</div></div>
    <div class="col-2 card stat"><div class="num">${t.guests}</div><div class="lbl">Guests</div></div>
    <div class="col-2 card stat"><div class="num">${t.nights}</div><div class="lbl">Nights</div></div>
    <div class="col-2 card stat"><div class="num">${t.orders}</div><div class="lbl">Orders</div></div>
    <div class="col-2 card stat"><div class="num">₹${t.revenueRooms.toFixed(2)}</div><div class="lbl">Room Revenue</div></div>
    <div class="col-2 card stat"><div class="num">₹${t.revenueMeals.toFixed(2)}</div><div class="lbl">Meals Revenue</div></div>
    <div class="col-2 card stat"><div class="num">₹${t.revenueTotal.toFixed(2)}</div><div class="lbl">Total Revenue</div></div>`;
}






function renderLedger(bookings, guests, rooms, meals, orders){
  const tbody = document.querySelector('#ledger-tbody'); 
  if(!tbody) return;

  tbody.innerHTML = bookings.map(b=>{
    const room = rooms.find(r=>r.id===b.roomId);
    const primary = guests.find(g=>g.id===b.guestId);

    // occupant names
    const occNames = (b.occupants||[])
      .map(o=>{
        const g = guests.find(z=>z.id===o.guestId); 
        return g ? `${g.name} (${g.phone||''})` : o.guestId;
      }).join('<br>');

    // Related orders
    const relatedOrders = orders.filter(o=>o.bookingId===b.id);
    const orderCount = relatedOrders.length;
    const orderTotal = relatedOrders.reduce((sum,o)=>
      sum + o.items.reduce((s,it)=>{
        const m = meals.find(mm=>mm.id===it.mealId); 
        return s+(m? m.price*it.qty:0);
      },0),0
    );

    const roomLabel = room ? '#'+room.number : '?';
    const guestLabel = primary ? primary.name : 'Unknown Guest';

    return `
      <tr class="booking-row" data-id="${b.id}">
        <td class="expand-room">${roomLabel}</td>
        <td class="expand-guest">${guestLabel}</td>
        <td class="expand-dates">${b.checkIn} → ${b.checkOut}</td>
        <td class="expand-orders">${orderCount}</td>
        <td class="expand-total">₹ ${(orderTotal).toFixed(2)}</td>
        <td><button class="btn" onclick="downloadInvoice('${b.id}')">Invoice</button></td>
      </tr>
      <tr class="hidden expand-row" id="expand-guest-${b.id}">
        <td colspan="6">
          <b>Primary:</b> ${guestLabel}${primary?.phone ? ' ('+primary.phone+')':''}<br>
          ${occNames? '<b>Other Occupants:</b><br>'+occNames : ''}
        </td>
      </tr>
      <tr class="hidden expand-row" id="expand-dates-${b.id}">
        <td colspan="6">Check-in: ${b.checkIn} ${b.checkInTime||''}<br>Check-out: ${b.checkOut} ${b.checkOutTime||''}</td>
      </tr>
      <tr class="hidden expand-row" id="expand-orders-${b.id}">
        <td colspan="6">
          ${relatedOrders.map(o=>`<div>${o.date} → ${
            o.items.map(it=>{
              const m=meals.find(mm=>mm.id===it.mealId);
              return `${m?m.name:it.mealId} × ${it.qty}`;
            }).join(', ')
          }</div>`).join('')}
        </td>
      </tr>
      <tr class="hidden expand-row" id="expand-total-${b.id}">
        <td colspan="6">Room Total: ₹${b.roomTotal||0}<br>Meals Total: ₹${orderTotal}</td>
      </tr>
    `;
  }).join('');

  // Expand/collapse handlers
  document.querySelectorAll('.expand-guest').forEach(td=>{
    td.onclick=()=>toggleRow('guest', td.closest('tr').dataset.id);
  });
  document.querySelectorAll('.expand-dates').forEach(td=>{
    td.onclick=()=>toggleRow('dates', td.closest('tr').dataset.id);
  });
  document.querySelectorAll('.expand-orders').forEach(td=>{
    td.onclick=()=>toggleRow('orders', td.closest('tr').dataset.id);
  });
  document.querySelectorAll('.expand-total').forEach(td=>{
    td.onclick=()=>toggleRow('total', td.closest('tr').dataset.id);
  });
}




// Export Reports as PDF
async function exportReportsPDF(){
  if (!window.jspdf || !window.html2canvas) { alert('PDF export libraries not loaded'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF('p','pt','a4');
  const page = document.querySelector('#reports-page');
  await html2canvas(page, { scale:2 }).then(canvas=>{
    const img = canvas.toDataURL('image/png');
    const imgProps= doc.getImageProperties(img);
    const pdfWidth = doc.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    doc.addImage(img, 'PNG', 0, 0, pdfWidth, pdfHeight);
  });
  doc.save('Reports.pdf');
}

// Export Reports as CSV
function exportReportsCSV(){
  const rows = [];
  const headers = ["Room","Guest","Check-in/out","Orders","Total"];
  rows.push(headers.join(","));
  document.querySelectorAll("#ledger-tbody tr").forEach(tr=>{
    const cols = [...tr.querySelectorAll("td")].map(td=> td.innerText.replace(/,/g," "));
    if(cols.length >= 5) rows.push(cols.slice(0,5).join(","));
  });
  const csvContent = "data:text/csv;charset=utf-8," + rows.join("\n");
  const link = document.createElement("a");
  link.setAttribute("href", encodeURI(csvContent));
  link.setAttribute("download", "Reports.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function downloadInvoice(bookingId){
  location.href = '/invoice/'+bookingId;
}


let revenueTrendChart, revenueSplitChart, mealsCategoryChart, mealsOptInChart;

function renderRevenueTrend(orders, meals){
  const ctx=document.getElementById('revenueTrendChart');
  if(!ctx)return;
  if(revenueTrendChart) revenueTrendChart.destroy();
  const dailyRevenue={};
  orders.forEach(o=>{
    const day=o.date.split(' ')[0];
    const total=o.items.reduce((s,it)=>{
      const m=meals.find(mm=>mm.id===it.mealId); return s+(m? m.price*it.qty:0);
    },0);
    dailyRevenue[day]=(dailyRevenue[day]||0)+total;
  });
  revenueTrendChart=new Chart(ctx,{type:'line',
    data:{labels:Object.keys(dailyRevenue),
      datasets:[{label:'Revenue Trend',data:Object.values(dailyRevenue)}]}});
}

function renderRevenueSplit(totals){
  const ctx=document.getElementById('revenueSplitChart');
  if(!ctx)return;
  if(revenueSplitChart) revenueSplitChart.destroy();
  revenueSplitChart=new Chart(ctx,{type:'doughnut',
    data:{labels:['Rooms','Meals'],
      datasets:[{data:[totals.revenueRooms, totals.revenueMeals]}]}});
}

function renderMealsCategory(orders, meals){
  const ctx = document.getElementById('mealsCategoryChart');
  if (!ctx) return;
  if (mealsCategoryChart) mealsCategoryChart.destroy();

  // Create an object to count meals by name
  const mealCounts = {};
  
  // Process all orders
  orders.forEach(order => {
    // Process each item in the order
    order.items.forEach(item => {
      // Find the meal in the meals array
      const meal = meals.find(m => m.id === item.mealId);
      
      if (meal) {
        // Use the meal name as the key
        if (!mealCounts[meal.name]) {
          mealCounts[meal.name] = 0;
        }
        mealCounts[meal.name] += parseInt(item.qty || 1);
      } else {
        // Fallback if meal not found
        const fallbackName = `Meal ${item.mealId}`;
        if (!mealCounts[fallbackName]) {
          mealCounts[fallbackName] = 0;
        }
        mealCounts[fallbackName] += parseInt(item.qty || 1);
      }
    });
  });

  // Create the chart
  mealsCategoryChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: Object.keys(mealCounts),
      datasets: [{
        label: 'Meals Ordered', 
        data: Object.values(mealCounts),
        backgroundColor: '#ffc107'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: 'Quantity Ordered'
          }
        },
        x: {
          title: {
            display: true,
            text: 'Meal Items'
          }
        }
      }
    }
  });
}



function renderMealsOptIn(bookings){
  const ctx=document.getElementById('mealsOptInChart');
  if(!ctx)return;
  if(mealsOptInChart) mealsOptInChart.destroy();
  const withMeals=bookings.filter(b=>b.mealsOptIn).length;
  const withoutMeals=bookings.length-withMeals;
  mealsOptInChart=new Chart(ctx,{type:'pie',
    data:{labels:['With Meals','Without Meals'],
      datasets:[{data:[withMeals,withoutMeals]}]}});
}

function resetReportFilters(){
  const yearSel = document.getElementById('year-select');
  if(yearSel) yearSel.value = "";
  document.querySelectorAll(".filter-bar button").forEach(btn=> btn.classList.remove("active"));
  loadReports('all');
}

// Dashboard helpers
function goto(url){ location.href = url; }
async function openPreview(bookingId){ location.href='/invoice/preview/'+bookingId; }
async function doCheckout(id){ const res=await api('/api/bookings/'+id+'/checkout',{method:'POST'}); if(res?.invoiceId) location.href='/invoice/'+res.invoiceId; }
// Bootstrap (fixed)
document.addEventListener('DOMContentLoaded', ()=>{
  if (document.querySelector('#guest-form')) { const s=document.querySelector('#guest-search'); if (s) s.addEventListener('input', ()=>loadGuests()); loadGuests(); }
  if (document.querySelector('#rooms-tbody')) loadRooms();
  if (document.querySelector('#booking-form') || document.querySelector('#bookings-tbody-booked') || document.querySelector('#bookings-tbody')) { hydrateBookingForm(); loadBookings(); }
  if (document.querySelector('#meals-tbody-Breakfast') || document.querySelector('#meals-tbody')) { loadMeals(); }
  if (document.querySelector('#meals-list')) { hydrateMealBooking(); }
  if (document.querySelector('#reports-page')) loadReports('week');
});

// ------------------- NEW FUNCTIONS ADDED -------------------

function filterByRange(list, range){
  const now=new Date();
  const startOfDay=d=>new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const start=startOfDay(now);
  let from=null,to=null;
  if(range==='today'){ from=start; to=new Date(start.getTime()+86400000); }
  if(range==='week'){ const day=now.getDay(); from=new Date(start.getTime()-day*86400000); to=new Date(from.getTime()+7*86400000); }
  if(range==='month'){ from=new Date(now.getFullYear(), now.getMonth(),1); to=new Date(now.getFullYear(), now.getMonth()+1,1); }
  if(range==='year'){ from=new Date(now.getFullYear(),0,1); to=new Date(now.getFullYear()+1,0,1); }
  if(range==='lastyear'){ from=new Date(now.getFullYear()-1,0,1); to=new Date(now.getFullYear(),0,1); }
  if(range==='all'){ return list; }
  if(/^[0-9]{4}$/.test(range)){ from=new Date(Number(range),0,1); to=new Date(Number(range)+1,0,1); }
  return list.filter(x=>{ const d=new Date(x.date||x.checkIn); return (!from||d>=from)&&(!to||d<to); });
}

async function exportReportsPDFStructured(){
  if(!window.jspdf){ alert('PDF export libraries not loaded'); return; }
  const { jsPDF }=window.jspdf;
  const doc=new jsPDF('p','pt','a4'); let y=40;
  doc.setFontSize(16); doc.text("Guest House Reports (Structured)",40,y); y+=20;
  const summary=document.querySelector('#reports-summary');
  if(summary){
    doc.setFontSize(12); doc.text("Summary:",40,y); y+=15;
    summary.querySelectorAll('.card').forEach(card=>{
      const lbl=card.querySelector('.lbl')?.innerText||'';
      const num=card.querySelector('.num')?.innerText||'';
      doc.text(lbl + ': ' + num,60,y); y+=15;
    });
  }
  y+=20; doc.setFontSize(14); doc.text("Ledger:",40,y); y+=20;
  const trs=document.querySelectorAll("#ledger-tbody tr");
  trs.forEach(tr=>{
    const text=tr.innerText.trim(); if(!text)return;
    if(tr.classList.contains("booking-row")){
      doc.setFontSize(12); doc.text("Booking: "+text,40,y); y+=15;
    } else {
      doc.setFontSize(11); doc.text("   → "+text,60,y); y+=12;
    }
    if(y>750){ doc.addPage(); y=40; }
  });
  doc.save("Reports_Hierarchical.pdf");
}

function exportReportsCSV(){
  const rows = [];
  rows.push("Type,Room,Guest,Check-in/out,Orders,Total,Details");
  const trs=document.querySelectorAll("#ledger-tbody tr");
  trs.forEach(tr=>{
    if(tr.classList.contains("booking-row")){
      const cols=[...tr.querySelectorAll("td")].map(td=>td.innerText.replace(/,/g," "));
      rows.push("Booking,"+cols.slice(0,5).join(","));
    } else if(tr.id.startsWith("expand-room-")){
      rows.push("→ Occupants,,,,,,"+tr.innerText.replace(/,/g," | "));
    } else if(tr.id.startsWith("expand-dates-")){
      rows.push("→ Dates,,,,,,"+tr.innerText.replace(/,/g," | "));
    } else if(tr.id.startsWith("expand-orders-")){
      rows.push("→ Orders,,,,,,"+tr.innerText.replace(/,/g," | "));
    } else if(tr.id.startsWith("expand-total-")){
      rows.push("→ Total,,,,,,"+tr.innerText.replace(/,/g," | "));
    }
  });
  const csvContent="data:text/csv;charset=utf-8,"+rows.join("\n");
  const link=document.createElement("a");
  link.setAttribute("href",encodeURI(csvContent));
  link.setAttribute("download","Reports_Hierarchical.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function exportReportsExcel(){
  if(!window.XLSX){ alert('Excel export library not loaded'); return; }
  const wb=XLSX.utils.book_new();
  const ws_data=[];
  ws_data.push(["Type","Room","Guest","Check-in/out","Orders","Total","Details"]);
  document.querySelectorAll("#ledger-tbody tr").forEach(tr=>{
    if(tr.classList.contains("booking-row")){
      const cols=[...tr.querySelectorAll("td")].map(td=>td.innerText);
      ws_data.push(["Booking",...cols.slice(0,5)]);
    } else if(tr.id.startsWith("expand-room-")){
      ws_data.push(["→ Occupants","","","","","",tr.innerText]);
    } else if(tr.id.startsWith("expand-dates-")){
      ws_data.push(["→ Dates","","","","","",tr.innerText]);
    } else if(tr.id.startsWith("expand-orders-")){
      ws_data.push(["→ Orders","","","","","",tr.innerText]);
    } else if(tr.id.startsWith("expand-total-")){
      ws_data.push(["→ Total","","","","","",tr.innerText]);
    }
  });
  const ws=XLSX.utils.aoa_to_sheet(ws_data);
  XLSX.utils.book_append_sheet(wb,ws,"Reports");
  XLSX.writeFile(wb,"Reports_Hierarchical.xlsx");
}

async function exportChartsPNG(){
  const charts=document.querySelectorAll("canvas");
  for(let i=0;i<charts.length;i++){
    const canvas=charts[i];
    if(canvas.offsetParent===null) continue; // skip hidden
    const link=document.createElement('a');
    link.download=`chart_${i+1}.png`;
    link.href=canvas.toDataURL("image/png");
    link.click();
  }
}

async function exportChartsPDF(){
  if(!window.jspdf){ alert('jsPDF not loaded'); return; }
  const { jsPDF }=window.jspdf;
  const doc=new jsPDF('p','pt','a4'); let y=40;
  const charts=document.querySelectorAll("canvas");
  for(let i=0;i<charts.length;i++){
    const canvas=charts[i];
    if(canvas.offsetParent===null) continue; // skip hidden
    const img=canvas.toDataURL("image/png");
    const imgProps=doc.getImageProperties(img);
    const pdfWidth=doc.internal.pageSize.getWidth()-80;
    const pdfHeight=(imgProps.height*pdfWidth)/imgProps.width;
    if(y+pdfHeight>doc.internal.pageSize.getHeight()){ doc.addPage(); y=40; }
    doc.addImage(img,'PNG',40,y,pdfWidth,pdfHeight); y+=pdfHeight+20;
  }
  doc.save("Charts.pdf");
}

function printReports(){ window.print(); }


function toggleRow(type, id){
  document.querySelector('#expand-'+type+'-'+id)?.classList.toggle('hidden');
}

let roomStatusFilter = 'all';

function setRoomFilter(val) {
  roomStatusFilter = val;
  document.querySelectorAll('[data-status-filter]').forEach(b =>
    b.classList.toggle('active', b.dataset.statusFilter === val)
  );
  loadRooms();
}

async function loadRooms(){
  const data = await api('/api/rooms');
  const tbody = document.querySelector('#rooms-tbody'); 
  if(!tbody) return;

  // Counts
  const counts = {
    available: data.filter(r => r.status === 'available').length,
    occupied: data.filter(r => r.status === 'occupied').length,
    under_maintenance: data.filter(r => r.status === 'under_maintenance').length,
    all: data.length
  };

  // Update filter buttons with counts
  document.querySelectorAll('[data-status-filter]').forEach(btn => {
    const val = btn.dataset.statusFilter;
    const label = val.replace('_',' ');
    btn.textContent = `${label.charAt(0).toUpperCase()+label.slice(1)} (${counts[val]})`;
  });

  // Apply filter
  let list = data;
  if (roomStatusFilter !== 'all') {
    list = data.filter(r => r.status === roomStatusFilter);
  }

  // Update summary
  const summaryEl = document.getElementById('room-summary');
  if (summaryEl) {
    summaryEl.innerHTML = `
      Available: <span style="color:green">${counts.available}</span> | 
      Occupied: <span style="color:orange">${counts.occupied}</span> | 
      Under Maintenance: <span style="color:red">${counts.under_maintenance}</span>
    `;
  }

  // Render table
  tbody.innerHTML = list.map(r=>`
    <tr>
      <td>${r.number}</td>
      <td>${r.type}</td>
      <td>₹ ${Number(r.rate).toFixed(2)}</td>
      <td><span class="badge ${
        r.status==='under_maintenance'?'red':
        r.status==='occupied'?'orange':'green'
      }">${r.status.replace('_',' ')}</span></td>
      <td class="table-actions">
        <button class="btn warn" onclick="editRoom('${r.id}')">Edit</button>
        <button class="btn danger" onclick="delRoom('${r.id}')">Delete</button>
        <button class="btn secondary" onclick="toggleMaintenance('${r.id}','${r.status}')">
          ${r.status==='under_maintenance' ? 'Mark Available' : 'Mark Maintenance'}
        </button>
      </td>
    </tr>`).join('') || '<tr><td colspan="5">No rooms found.</td></tr>';
}

let editingInventoryId = null;

async function loadInventory(){
  const data = await api('/api/inventory');
  const tbody = document.querySelector('#inventory-tbody');
  if (!tbody) return;

  tbody.innerHTML = data.map(i => `
    <tr>
      <td>${i.name}</td>
      <td>${i.category}</td>
      <td>${i.quantity}</td>
      <td>${i.unit}</td>
      <td>${i.available ? 'Yes' : 'No'}</td>
      <td class="table-actions">
        <button class="btn warn" onclick="editInventoryItem('${i.id}')">Edit</button>
        <button class="btn danger" onclick="delInventoryItem('${i.id}')">Delete</button>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="6">No inventory items.</td></tr>';
}

async function addInventoryItem(e){
  e.preventDefault();
  const f = e.target;
  const payload = {
    name: f.name.value.trim(),
    category: f.category.value,
    quantity: Number(f.quantity.value),
    unit: f.unit.value,
    available: f.available.checked
  };

  if (editingInventoryId){
    await api('/api/inventory/'+editingInventoryId, {
      method:'PUT',
      body: JSON.stringify(payload)
    });
    editingInventoryId = null;
    f.querySelector('button[type=submit]').textContent='Save Item';
  } else {
    await api('/api/inventory', {
      method:'POST',
      body: JSON.stringify(payload)
    });
  }

  f.reset();
  loadInventory();
}

async function editInventoryItem(id){
  const list = await api('/api/inventory');
  const i = list.find(x=>x.id===id);
  if (!i) return;

  const f = document.querySelector('#inventory-form');
  editingInventoryId = id;
  f.name.value = i.name;
  f.category.value = i.category;
  f.quantity.value = i.quantity;
  f.unit.value = i.unit;
  f.available.checked = !!i.available;
  f.querySelector('button[type=submit]').textContent='Update Item';
}

async function delInventoryItem(id){
  if (!confirm('Delete this item?')) return;
  await api('/api/inventory/'+id, { method:'DELETE' });
  loadInventory();
}

