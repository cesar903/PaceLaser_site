const demoPixKey = '7d3a9032-b17c-4c44-b3e2-90ee42805b61';

function validate(data) {
  const name = String(data?.name ?? '').trim().normalize('NFC').replace(/ +/g, ' ');
  const bib = String(data?.bib ?? '').trim();
  let time = String(data?.time ?? '').trim();
  if (name && !/^[\p{L}\p{M}0-9][\p{L}\p{M}0-9 .’'-]{1,59}$/u.test(name)) throw new Error('Informe um nome de 2 a 60 caracteres.');
  if (!/^\d{1,8}$/.test(bib)) throw new Error('Informe um número de peito de até 8 dígitos.');
  if (/^\d{1,6}$/.test(time)) {
    time = time.padStart(6, '0').match(/\d{2}/g).join(':');
  } else if (/^\d{1,2}:[0-5]\d$/.test(time)) {
    time = '00:' + time.padStart(5, '0');
  } else if (/^\d:[0-5]\d:[0-5]\d$/.test(time)) {
    time = '0' + time;
  }
  if (!/^\d{2}:[0-5]\d:[0-5]\d$/.test(time)) throw new Error('Use MM:SS ou HH:MM:SS para o tempo.');
  const distance = data?.distance;
  if (![5, 6, 7, 10, 15, 21, 42].some(km => distance === km || distance === String(km))) {
    throw new Error('Selecione a distância que você percorreu.');
  }
  return { name: name || null, bib, time, distance: Number(distance) };
}

function medalText(entry) {
  const time = entry.time.replace(/^00:/, '');
  const result = entry.distance ? entry.distance + 'k ' + time : time;
  return [entry.name, result].filter(Boolean).join('\r\n');
}

module.exports = { validate, demoPixKey, medalText };
