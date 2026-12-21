const demoPixKey = '7d3a9032-b17c-4c44-b3e2-90ee42805b61';

function validate(data) {
  const name = String(data?.name ?? '').normalize('NFC').replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim().toUpperCase();
  const bib = String(data?.bib ?? '').trim();
  let time = String(data?.time ?? '').trim();
  if (!/^\d{1,8}$/.test(bib)) throw new Error('Informe um número de peito de até 8 dígitos.');
  if (/^\d{1,6}$/.test(time)) {
    time = time.padStart(6, '0').match(/\d{2}/g).join(':');
  } else if (/^\d{1,2}:[0-5]\d$/.test(time)) {
    time = '00:' + time.padStart(5, '0');
  } else if (/^\d:[0-5]\d:[0-5]\d$/.test(time)) {
    time = '0' + time;
  }
  if (!/^\d{2}:[0-5]\d:[0-5]\d$/.test(time)) throw new Error('Use MM:SS ou HH:MM:SS para o tempo.');
  const rawDistance = data?.distance;
  const input = typeof rawDistance === 'string' || typeof rawDistance === 'number'
    ? String(rawDistance).trim().replace(',', '.')
    : '';
  const distance = Number(input);
  if (!/^\d+(?:\.\d+)?$/.test(input) || !Number.isFinite(distance) || distance <= 0) {
    throw new Error('Informe uma distância maior que zero em km. Ex.: 3,5.');
  }
  return { name: name || null, bib, time, distance };
}

function medalText(entry) {
  const time = entry.time.replace(/^00:/, '');
  const result = entry.distance ? String(entry.distance).replace('.', ',') + 'k ' + time : time;
  return [entry.name?.toUpperCase(), result].filter(Boolean).join('\r\n');
}

module.exports = { validate, demoPixKey, medalText };
