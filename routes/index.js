const express = require('express');
const router = express.Router();
const dayjs = require('dayjs');
const { readJSON, writeJSON, genId } = require('../lib/fileStore');

function nowCategory() {
  const hr = dayjs().hour();
  if (hr >= 5 && hr < 11) return 'Breakfast';
  if (hr >= 11 && hr < 16) return 'Lunch';
  if (hr >= 16 && hr < 19) return 'Snacks';
  return 'Dinner';
}

function diffNights(a, b) {
  const ms = (new Date(b).setHours(12,0,0,0) - new Date(a).setHours(12,0,0,0));
  return Math.max(1, Math.ceil(ms / (1000*60*60*24)));
}

function nightsSoFar(checkIn, checkOut) {
  const today = dayjs().format('YYYY-MM-DD');
  const end = dayjs(today).isBefore(dayjs(checkOut)) ? today : checkOut;
  return diffNights(checkIn, end);
}

function hasGuestOverlap(bookings, candidate, excludeId = null){
  const cStart = new Date(candidate.checkIn);
  const cEnd = new Date(candidate.checkOut);
  function ov(aStart, aEnd, bStart, bEnd){
    return (new Date(aStart) <= new Date(bEnd)) && (new Date(bStart) <= new Date(aEnd));
  }
  const candIds = new Set([candidate.guestId, ...(candidate.occupants||[]).map(o=>o.guestId)]);
  for (const b of bookings){
    if (excludeId && b.id === excludeId) continue;
    if (['cancelled','checked_out'].includes(b.status)) continue;
    if (!ov(candidate.checkIn, candidate.checkOut, b.checkIn, b.checkOut)) continue;
    const bIds = new Set([b.guestId, ...(b.occupants||[]).map(o=>o.guestId)]);
    for (const id of candIds){ if (bIds.has(id)) return true; }
  }
  return false;
}

router.get('/', (req, res)=>res.redirect('/dashboard'));

router.get('/dashboard', (req, res) => {
  const bookings = readJSON('bookings.json', []);
  const guests = readJSON('guests.json', []);
  const rooms = readJSON('rooms.json', []);
  const orders = readJSON('meal_bookings.json', []);
  const meals = readJSON('meals.json', []);

  const active = bookings.filter(b => b.status === 'checked_in');
  const occupiedCount = new Set(active.map(b=>b.roomId)).size;

  let presentGuests = 0;
  active.forEach(b=>{
    const ids = new Set([b.guestId, ...(b.occupants||[]).map(o=>o.guestId)]);
    presentGuests += ids.size;
  });

  const todayStr = dayjs().format('YYYY-MM-DD');
  const todaysMeals = orders.filter(o => (o.date||'').startsWith(todayStr));

  const rows = active.map(b => {
    const guest = guests.find(g => g.id === b.guestId) || {};
    const room = rooms.find(r => r.id === b.roomId) || { rate: 0, number: '?' };

    const myOrders = orders.filter(o => o.bookingId === b.id);
    const deliveredOrders = myOrders.filter(o => !!o.delivered);
    const mealsCount = deliveredOrders.reduce((s,o)=>s+o.items.reduce((s2,i)=>s2+i.qty,0),0);
    const mealsAmount = deliveredOrders.reduce((sum,o)=> sum + o.items.reduce((s2,i)=>{
      const m = meals.find(mm=>mm.id===i.mealId); return s2 + (m? Number(m.price)*Number(i.qty):0);
    },0), 0);

    const nights_sf = nightsSoFar(b.checkIn, b.checkOut);
    const roomTotalSoFar = nights_sf * Number(room.rate || 0);
    const grandSoFar = roomTotalSoFar + mealsAmount;

    return { b, guest, room, mealsCount, mealsAmount, nights_sf, roomTotalSoFar, grandSoFar };
  });

  res.render('dashboard', {
    stats: { presentGuests, roomsOccupied: occupiedCount, mealsOrderedToday: todaysMeals.length },
    rows
  });
});

router.get('/reports', (req,res)=>res.render('reports'));

router.get('/api/reports', (req,res)=>{
  const bookings = readJSON('bookings.json', []);
  const rooms = readJSON('rooms.json', []);
  const orders = readJSON('meal_bookings.json', []);
  const invoices = readJSON('invoices.json', []);
  const guests = readJSON('guests.json', []);
  const meals = readJSON('meals.json', []);

  const range = req.query.range || 'all';
  const from = req.query.from ? normalizeDate(req.query.from) : null;
  const to = req.query.to ? normalizeDate(req.query.to) : null;
  const now = normalizeDate(new Date());

  function normalizeDate(d){
    if(!d) return null;
    const nd = new Date(d);
    if(isNaN(nd)) return null;
    return new Date(nd.getFullYear(), nd.getMonth(), nd.getDate()); // midnight
  }

  function inRangeDate(d){
    const nd = normalizeDate(d);
    if(!nd) return false;
    if(from && nd < from) return false;
    if(to && nd > to) return false;

    if(range === 'today'){
      return nd.getTime() === now.getTime();
    }
    if(range === 'week'){
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay()); // start of week (Sunday)
      const end = new Date(start); end.setDate(start.getDate() + 7);
      return nd >= start && nd < end;
    }
    if(range === 'month'){
      return nd.getMonth() === now.getMonth() && nd.getFullYear() === now.getFullYear();
    }
    if(range === 'year'){
      return nd.getFullYear() === now.getFullYear();
    }
    if(range === 'lastyear'){
      return nd.getFullYear() === now.getFullYear() - 1;
    }
    return true;
  }

  // Bookings: include if check-in OR check-out falls in range
  const inRangeBookings = bookings.filter(b=> inRangeDate(b.checkIn) || inRangeDate(b.checkOut));
  // Orders: filter by order.date (YYYY-MM-DD HH:mm:ss)
  const inRangeOrders = orders.filter(o=> inRangeDate((o.date||'').split(" ")[0]));
  // Invoices: filter by createdAt
  const inRangeInvoices = invoices.filter(i=> inRangeDate(i.createdAt));

  // Nights
  const nights = inRangeBookings.reduce((sum,b)=> sum + diffNights(b.checkIn,b.checkOut),0);

  // Delivered meals count
  const deliveredOrders = inRangeOrders.filter(o=>!!o.delivered);
  const deliveredMealsCount = deliveredOrders.reduce((sum,o)=>
    sum + o.items.reduce((s2,i)=>s2+Number(i.qty||0),0),0
  );

  // Revenue totals
  const roomTotal = inRangeInvoices.reduce((s,i)=>s+Number(i.roomTotal||0),0);
  const mealsTotal = inRangeInvoices.reduce((s,i)=>s+Number(i.mealsTotal||0),0);
  const grandTotal = inRangeInvoices.reduce((s,i)=>s+Number(i.grandTotal||0),0);

  res.json({
    range,
    counts: { 
      bookings: inRangeBookings.length, 
      orders: inRangeOrders.length, 
      invoices: inRangeInvoices.length,
      nights,
      deliveredOrders: deliveredMealsCount
    },
    revenue: { roomTotal, mealsTotal, grandTotal },
    full: { bookings: inRangeBookings, orders: inRangeOrders, invoices: inRangeInvoices, rooms, guests, meals }
  });
});


router.get('/guest-management', (req,res)=>res.render('guest-management'));
router.get('/room-management', (req,res)=>res.render('room-management'));
router.get('/room-booking', (req,res)=>res.render('room-booking'));
router.get('/meals-management', (req,res)=>res.render('meals-management'));
router.get('/meals-booking', (req,res)=>res.render('meals-booking'));

router.get('/api/guests', (req,res)=>{
  const guests = readJSON('guests.json', []);
  const q = (req.query.q||'').trim().toLowerCase();
  let list = guests;
  if (q) list = guests.filter(g => (g.name||'').toLowerCase().includes(q) || (g.phone||'').toLowerCase().includes(q));
  list.sort((a,b)=> (b.isPresent===true) - (a.isPresent===true) || (a.name||'').localeCompare(b.name||''));
  res.json(list);
});

router.post('/api/guests', (req,res)=>{
  const guests = readJSON('guests.json', []);
  const { name, phone, idType, idNumber, isPresent } = req.body;
  const g = { id: genId(), name, phone, idType, idNumber, isPresent: !!isPresent, createdAt: new Date().toISOString() };
  guests.push(g); writeJSON('guests.json', guests); res.json(g);
});

router.put('/api/guests/:id', (req,res)=>{
  const guests = readJSON('guests.json', []);
  const i = guests.findIndex(x=>x.id===req.params.id);
  if(i===-1) return res.status(404).json({error:'Not found'});
  guests[i] = { ...guests[i], ...req.body, isPresent: req.body.isPresent === undefined ? guests[i].isPresent : !!req.body.isPresent };
  writeJSON('guests.json', guests); res.json(guests[i]);
});

router.delete('/api/guests/:id', (req,res)=>{
  const guests = readJSON('guests.json', []);
  writeJSON('guests.json', guests.filter(x=>x.id!==req.params.id)); res.json({ok:true});
});

// GET rooms → dynamic occupied
router.get('/api/rooms', (req,res)=> {
  const rooms = readJSON('rooms.json', []);
  const bookings = readJSON('bookings.json', []);
  const now = new Date();

  const roomsWithStatus = rooms.map(r => {
    let status = r.status || 'available';
    if (status !== 'under_maintenance') {
      const activeBooking = bookings.find(b =>
        b.roomId === r.id &&
        !['cancelled','checked_out'].includes(b.status) &&
        new Date(b.checkIn) <= now &&
        new Date(b.checkOut) >= now
      );
      if (activeBooking) status = 'occupied';
    }
    return { ...r, status };
  });

  res.json(roomsWithStatus);
});

router.post('/api/rooms', (req,res)=>{
  const rooms = readJSON('rooms.json', []);
  const { number, type, rate, status } = req.body;
  const r = { id: genId(), number, type, rate: Number(rate), status: status || 'available', createdAt: new Date().toISOString() };
  rooms.push(r); writeJSON('rooms.json', rooms); res.json(r);
});

router.put('/api/rooms/:id', (req,res)=>{
  const rooms = readJSON('rooms.json', []);
  const i = rooms.findIndex(x=>x.id===req.params.id);
  if(i===-1) return res.status(404).json({error:'Not found'});
  rooms[i] = { ...rooms[i], ...req.body, rate: Number(req.body.rate ?? rooms[i].rate) };
  writeJSON('rooms.json', rooms); res.json(rooms[i]);
});

router.delete('/api/rooms/:id', (req,res)=>{
  const rooms = readJSON('rooms.json', []);
  writeJSON('rooms.json', rooms.filter(x=>x.id!==req.params.id)); res.json({ok:true});
});

// Get all bookings
router.get('/api/bookings', (req,res)=> 
  res.json(readJSON('bookings.json', []))
);

// Create booking
router.post('/api/bookings', (req,res)=>{
  const { guestId, roomId, checkIn, checkOut, status, checkInTime, checkOutTime, occupants, mealsOptIn } = req.body;
  const bookings = readJSON('bookings.json', []);
  const rooms = readJSON('rooms.json', []);

  // Block booking if room under maintenance
  const room = rooms.find(r => r.id === roomId);
  if (room && room.status === 'under_maintenance') {
    return res.status(400).json({ error: 'Room is under maintenance and cannot be booked' });
  }

  // Prevent double-booking
  const roomOverlap = bookings.some(b => 
    b.roomId === roomId && 
    !['cancelled','checked_out'].includes(b.status) &&
    (new Date(checkIn) <= new Date(b.checkOut)) && 
    (new Date(b.checkIn) <= new Date(checkOut))
  );
  if (roomOverlap) return res.status(400).json({ error:'Room already booked for selected dates' });

  // Prevent same guest overlap
  const candidate = { guestId, roomId, checkIn, checkOut, occupants: Array.isArray(occupants)?occupants:[] };
  if (hasGuestOverlap(bookings, candidate)) {
    return res.status(400).json({ error:'Guest already booked in selected dates' });
  }

  // Save booking
  const b = { 
    id: genId(), guestId, roomId, checkIn, checkOut,
    checkInTime: checkInTime||null, checkOutTime: checkOutTime||null,
    status: status||'booked', occupants: Array.isArray(occupants)?occupants:[],
    mealsOptIn: !!mealsOptIn,
    createdAt: new Date().toISOString() 
  };
  bookings.push(b); 
  writeJSON('bookings.json', bookings); 
  res.json(b);
});

// Update booking
router.put('/api/bookings/:id', (req,res)=>{
  const bookings = readJSON('bookings.json', []);
  const i = bookings.findIndex(x=>x.id===req.params.id);
  if(i===-1) return res.status(404).json({error:'Not found'});

  const rooms = readJSON('rooms.json', []);
  const next = { ...bookings[i], ...req.body };
  if (typeof next.mealsOptIn !== 'undefined') next.mealsOptIn = !!next.mealsOptIn;

  // Block booking if room under maintenance
  const room = rooms.find(r => r.id === next.roomId);
  if (room && room.status === 'under_maintenance') {
    return res.status(400).json({ error: 'Room is under maintenance and cannot be booked' });
  }

  // Prevent double-booking
  const roomOverlap = bookings.some(b => 
    b.id !== next.id &&
    b.roomId === next.roomId && 
    !['cancelled','checked_out'].includes(b.status) &&
    (new Date(next.checkIn) <= new Date(b.checkOut)) && 
    (new Date(b.checkIn) <= new Date(next.checkOut))
  );
  if (roomOverlap) return res.status(400).json({ error:'Room already booked for selected dates' });

  // Prevent same guest overlap
  if (hasGuestOverlap(bookings, next, next.id)) {
    return res.status(400).json({ error:'Guest already booked in selected dates' });
  }

  // Save update
  bookings[i] = next;
  writeJSON('bookings.json', bookings);

  // Auto-generate invoice on checkout
  if (next.status === 'checked_out') {
    const invoices = readJSON('invoices.json', []);
    const rooms = readJSON('rooms.json', []);
    const meals = readJSON('meals.json', []);
    const orders = readJSON('meal_bookings.json', []);

    const room = rooms.find(r => r.id === next.roomId);
    const nights = diffNights(next.checkIn, next.checkOut);
    const roomRate = room ? (room.rate||0) : 0;
    const roomTotal = roomRate * nights;

    const delivered = orders.filter(o => o.bookingId === next.id && !!o.delivered);
    let items = [], mealsTotal = 0;
    delivered.forEach(o => {
      o.items.forEach(it => {
        const m = meals.find(mm => mm.id === it.mealId); 
        if (!m) return;
        const line = Number(m.price) * Number(it.qty);
        mealsTotal += line;
        items.push({ name: m.name, qty: Number(it.qty), price: Number(m.price), line });
      });
    });

    const invoice = {
      id: genId(),
      createdAt: new Date().toISOString(),
      bookingId: next.id,
      nights, roomRate, roomTotal,
      mealsTotal, grandTotal: roomTotal + mealsTotal,
      items
    };
    invoices.push(invoice);
    writeJSON('invoices.json', invoices);
  }

  res.json(bookings[i]);
});

// Delete booking
router.delete('/api/bookings/:id', (req,res)=>{
  const bookings = readJSON('bookings.json', []);
  writeJSON('bookings.json', bookings.filter(x=>x.id!==req.params.id)); 
  res.json({ok:true});
});


router.get('/api/meals', (req,res)=>{
  const meals = readJSON('meals.json', []);
  const { category, onlyAvailable } = req.query;
  let out = meals;
  if (category) out = out.filter(m=>m.category===category);
  if (onlyAvailable==='true') out = out.filter(m=>!!m.available);
  res.json(out);
});

router.post('/api/meals', (req,res)=>{
  const meals = readJSON('meals.json', []);
  const { name, category, price, available, stock } = req.body;
  const m = { id: genId(), name, category, price:Number(price), available: available==='true'||available===true, stock: Number(stock||0), createdAt: new Date().toISOString() };
  meals.push(m); writeJSON('meals.json', meals); res.json(m);
});

router.put('/api/meals/:id', (req,res)=>{
  const meals = readJSON('meals.json', []);
  const i = meals.findIndex(x=>x.id===req.params.id);
  if(i===-1) return res.status(404).json({error:'Not found'});
  meals[i] = {
    ...meals[i],
    ...req.body,
    price: Number(typeof req.body.price !== 'undefined' ? req.body.price : meals[i].price),
    available: (typeof req.body.available === 'string') ? (req.body.available === 'true') : (typeof req.body.available !== 'undefined' ? req.body.available : meals[i].available),
    stock: Number((typeof req.body.stock !== 'undefined' ? req.body.stock : meals[i].stock) || 0)
  };
  writeJSON('meals.json', meals); 
  res.json(meals[i]);
});

router.delete('/api/meals/:id', (req,res)=>{
  const meals = readJSON('meals.json', []);
  writeJSON('meals.json', meals.filter(x=>x.id!==req.params.id)); res.json({ok:true});
});

router.get('/api/meal-bookings', (req,res)=>{
  const orders = readJSON('meal_bookings.json', []);
  const { bookingId } = req.query;
  if (bookingId) return res.json(orders.filter(o => o.bookingId === bookingId));
  res.json(orders);
});

router.post('/api/meal-bookings', (req,res)=>{
  const meals = readJSON('meals.json', []);
  const orders = readJSON('meal_bookings.json', []);
  const { bookingId, items, tag } = req.body;
  
  // check stock availability
  for(const it of items){
    const m = meals.find(mm=>mm.id===it.mealId);
    if(!m) return res.status(400).json({error:`Meal not found: ${it.mealId}`});
    if(Number(m.stock) < Number(it.qty)){
      return res.status(400).json({error:`Not enough stock for ${m.name}. Only ${m.stock} left.`});
    }
  }

  // reduce stock
  items.forEach(it=>{
    const m = meals.find(mm=>mm.id===it.mealId);
    if(m) m.stock = Number(m.stock) - Number(it.qty);
  });
  writeJSON('meals.json', meals);

  const order = { id: genId(), bookingId, items: (items||[]).map(i=>({ mealId: i.mealId, qty: Number(i.qty||1) })), delivered: false, tag: tag||null, date: dayjs().format('YYYY-MM-DD HH:mm:ss') };
  orders.push(order); writeJSON('meal_bookings.json', orders); res.json(order);
});

router.put('/api/meal-bookings/:id', (req,res)=>{
  const orders = readJSON('meal_bookings.json', []);
  const i = orders.findIndex(x=>x.id===req.params.id);
  if(i===-1) return res.status(404).json({error:'Not found'});
  const patch = { ...req.body };
  if (patch.items) patch.items = patch.items.map(it => ({ mealId: it.mealId, qty: Number(it.qty||1) }));
  orders[i] = { ...orders[i], ...patch };
  writeJSON('meal_bookings.json', orders); res.json(orders[i]);
});

router.delete('/api/meal-bookings/:id', (req,res)=>{
  const orders = readJSON('meal_bookings.json', []);
  writeJSON('meal_bookings.json', orders.filter(x=>x.id!==req.params.id)); res.json({ok:true});
});

router.get('/api/time-category', (req,res)=> res.json({ category: nowCategory() }));

router.post('/api/bookings/:id/checkout', (req, res) => {
  const bookings = readJSON('bookings.json', []);
  const rooms = readJSON('rooms.json', []);
  const meals = readJSON('meals.json', []);
  const orders = readJSON('meal_bookings.json', []);
  const invoices = readJSON('invoices.json', []);
  const guests = readJSON('guests.json', []);

  const idx = bookings.findIndex(x => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Booking not found' });

  bookings[idx].status = 'checked_out';
  if (!bookings[idx].checkOutTime) bookings[idx].checkOutTime = dayjs().format('HH:mm');
  writeJSON('bookings.json', bookings);

  const primary = guests.find(g=>g.id===bookings[idx].guestId);
  if (primary) primary.isPresent = false;
  (bookings[idx].occupants||[]).forEach(o=>{
    const gg = guests.find(g=>g.id===o.guestId); if (gg) gg.isPresent = false;
  });
  writeJSON('guests.json', guests);

  const b = bookings[idx];
  const room = rooms.find(r => r.id === b.roomId) || { rate: 0, number: '?' };
  const nights = diffNights(b.checkIn, b.checkOut);
  const roomRate = Number(room.rate || 0);
  const roomTotal = nights * roomRate;

  const delivered = orders.filter(o => o.bookingId === b.id && !!o.delivered);
  let items = [], mealsTotal = 0;
  delivered.forEach(o => {
    o.items.forEach(it => {
      const m = meals.find(mm => mm.id === it.mealId); if (!m) return;
      const line = Number(m.price) * Number(it.qty);
      mealsTotal += line;
      items.push({ name: m.name, qty: Number(it.qty), price: Number(m.price), line });
    });
  });

  const invoice = {
    id: genId(),
    createdAt: new Date().toISOString(),
    bookingId: b.id,
    nights, roomRate, roomTotal,
    mealsTotal, grandTotal: roomTotal + mealsTotal,
    items
  };
  invoices.push(invoice); writeJSON('invoices.json', invoices);
  res.json({ ok:true, invoiceId: invoice.id });
});

router.get('/invoice/:id', (req,res)=>{
  const invoices = readJSON('invoices.json', []);
  const bookings = readJSON('bookings.json', []);
  const guests = readJSON('guests.json', []);
  const rooms = readJSON('rooms.json', []);
  const inv = invoices.find(i=>i.id===req.params.id);
  if (!inv) return res.status(404).send('Invoice not found');
  const b = bookings.find(x=>x.id===inv.bookingId) || {};
  const g = guests.find(x=>x.id===b.guestId) || {};
  const r = rooms.find(x=>x.id===b.roomId) || {};
  res.render('invoice', { inv: inv, b, g, r, final: true });
});

router.get('/invoice/preview/:bookingId', (req,res)=>{
  const bookings = readJSON('bookings.json', []);
  const rooms = readJSON('rooms.json', []);
  const meals = readJSON('meals.json', []);
  const orders = readJSON('meal_bookings.json', []);
  const guests = readJSON('guests.json', []);

  const b = bookings.find(x=>x.id===req.params.bookingId);
  if (!b) return res.status(404).send('Booking not found');
  const r = rooms.find(x=>x.id===b.roomId) || { rate: 0, number: '?' };
  const g = guests.find(x=>x.id===b.guestId) || {};

  const nights = diffNights(b.checkIn, b.checkOut);
  const roomRate = Number(r.rate||0);
  const roomTotal = nights * roomRate;

  const delivered = orders.filter(o => o.bookingId === b.id && !!o.delivered);
  let items = [], mealsTotal = 0;
  delivered.forEach(o => {
    o.items.forEach(it => {
      const m = meals.find(mm => mm.id === it.mealId); if (!m) return;
      const line = Number(m.price) * Number(it.qty);
      mealsTotal += line; items.push({ name: m.name, qty: Number(it.qty), price: Number(m.price), line });
    });
  });

  const inv = { id:'PREVIEW', createdAt:new Date().toISOString(), bookingId:b.id,
    nights, roomRate, roomTotal, mealsTotal, grandTotal: roomTotal + mealsTotal, items };
  res.render('invoice', { inv, b, g, r, final: false });
});

module.exports = router;

// Kitchen Inventory Page
router.get('/inventory', (req, res) => {
  res.render('kitchen-inventory');   // ✅ must match views/kitchen-inventory.ejs
});


// Inventory API
router.get('/api/inventory', (req,res)=>{
  res.json(readJSON('inventory.json', []));
});

router.post('/api/inventory', (req,res)=>{
  const list = readJSON('inventory.json', []);
  const { name, category, quantity, unit, available } = req.body;
  const i = {
    id: genId(),
    name,
    category,
    quantity: Number(quantity) || 0,
    unit,
    available: !!available,
    createdAt: new Date().toISOString()
  };
  list.push(i);
  writeJSON('inventory.json', list);
  res.json(i);
});

router.put('/api/inventory/:id', (req,res)=>{
  const list = readJSON('inventory.json', []);
  const idx = list.findIndex(x=>x.id===req.params.id);
  if (idx === -1) return res.status(404).json({error:'Not found'});
  list[idx] = { ...list[idx], ...req.body,
    quantity: Number(req.body.quantity ?? list[idx].quantity),
    available: !!(req.body.available ?? list[idx].available)
  };
  writeJSON('inventory.json', list);
  res.json(list[idx]);
});

router.delete('/api/inventory/:id', (req,res)=>{
  let list = readJSON('inventory.json', []);
  list = list.filter(x=>x.id!==req.params.id);
  writeJSON('inventory.json', list);
  res.json({success:true});
});
