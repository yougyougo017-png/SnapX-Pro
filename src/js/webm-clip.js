const ID = {
  EBML: 0x1a45dfa3,
  SEGMENT: 0x18538067,
  INFO: 0x1549a966,
  TRACKS: 0x1654ae6b,
  CLUSTER: 0x1f43b675,
  TIMECODE: 0xe7,
  SIMPLE_BLOCK: 0xa3,
  BLOCK_GROUP: 0xa0,
  BLOCK: 0xa1,
  REFERENCE_BLOCK: 0xfb,
  TIMECODE_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACK_ENTRY: 0xae,
  TRACK_NUMBER: 0xd7,
  TRACK_TYPE: 0x83
};

const ID_BYTES = {
  SEGMENT: new Uint8Array([0x18, 0x53, 0x80, 0x67]),
  INFO: new Uint8Array([0x15, 0x49, 0xa9, 0x66]),
  CLUSTER: new Uint8Array([0x1f, 0x43, 0xb6, 0x75]),
  TIMECODE: new Uint8Array([0xe7]),
  DURATION: new Uint8Array([0x44, 0x89])
};

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function readVint(bytes, pos, strip = true) {
  if (pos >= bytes.length) throw new Error('Unexpected end of recording data.');
  const first = bytes[pos];
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && !(first & mask)) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8) throw new Error('Invalid recording data.');
  let value = strip ? first & (mask - 1) : first;
  let allOnes = strip && (first & (mask - 1)) === (mask - 1);
  for (let i = 1; i < length; i += 1) {
    if (pos + i >= bytes.length) throw new Error('Unexpected end of recording data.');
    value = value * 256 + bytes[pos + i];
    if (bytes[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: allOnes };
}

function readId(bytes, pos) {
  if (pos >= bytes.length) throw new Error('Unexpected end of recording data.');
  const first = bytes[pos];
  let mask = 0x80;
  let length = 1;
  while (length <= 4 && !(first & mask)) {
    mask >>= 1;
    length += 1;
  }
  if (length > 4) throw new Error('Invalid recording data.');
  let id = 0;
  for (let i = 0; i < length; i += 1) {
    if (pos + i >= bytes.length) throw new Error('Unexpected end of recording data.');
    id = id * 256 + bytes[pos + i];
  }
  return { id, length };
}

function readUint(bytes, start, end) {
  let value = 0;
  for (let i = start; i < end; i += 1) value = value * 256 + bytes[i];
  return value;
}

function readInt16(bytes, pos) {
  const value = (bytes[pos] << 8) | bytes[pos + 1];
  return value > 0x7fff ? value - 0x10000 : value;
}

function parseElements(bytes, start, end) {
  const elements = [];
  let pos = start;
  while (pos < end) {
    try {
      const id = readId(bytes, pos);
      const size = readVint(bytes, pos + id.length);
      const dataStart = pos + id.length + size.length;
      const dataEnd = size.unknown ? end : dataStart + size.value;
      if (dataEnd > end) break;
      elements.push({
        id: id.id,
        offset: pos,
        dataStart,
        dataEnd,
        unknown: size.unknown
      });
      if (size.unknown) break;
      pos = dataEnd;
    } catch {
      break;
    }
  }
  return elements;
}

function parseTrackTypes(bytes, tracksElement) {
  const video = new Set();
  const audio = new Set();
  if (!tracksElement) return { video, audio };
  const entries = parseElements(bytes, tracksElement.dataStart, tracksElement.dataEnd);
  for (const entry of entries) {
    if (entry.id !== ID.TRACK_ENTRY) continue;
    let number = null;
    let type = null;
    for (const child of parseElements(bytes, entry.dataStart, entry.dataEnd)) {
      if (child.id === ID.TRACK_NUMBER) number = readUint(bytes, child.dataStart, child.dataEnd);
      if (child.id === ID.TRACK_TYPE) type = readUint(bytes, child.dataStart, child.dataEnd);
    }
    if (number == null) continue;
    if (type === 1) video.add(number);
    else if (type === 2) audio.add(number);
  }
  if (!video.size) video.add(1);
  return { video, audio };
}

function parseTimecodeScale(bytes, infoElement) {
  if (!infoElement) return 1_000_000;
  for (const child of parseElements(bytes, infoElement.dataStart, infoElement.dataEnd)) {
    if (child.id === ID.TIMECODE_SCALE) {
      const value = readUint(bytes, child.dataStart, child.dataEnd);
      if (value > 0) return value;
    }
  }
  return 1_000_000;
}

function parseWebm(bytes) {
  const top = parseElements(bytes, 0, bytes.length);
  const segment = top.find((element) => element.id === ID.SEGMENT);
  if (!segment) throw new Error('This recording is not a valid WebM file.');
  const segmentChildren = parseElements(bytes, segment.dataStart, segment.dataEnd);
  const info = segmentChildren.find((element) => element.id === ID.INFO);
  const tracks = segmentChildren.find((element) => element.id === ID.TRACKS);
  const firstCluster = segmentChildren.find((element) => element.id === ID.CLUSTER);
  if (!firstCluster) throw new Error('The recording has not started yet.');
  const trackTypes = parseTrackTypes(bytes, tracks);
  const timecodeScale = parseTimecodeScale(bytes, info);
  const clusters = [];
  let pos = firstCluster.offset;
  while (pos < bytes.length) {
    let clusterId;
    let clusterSize;
    try {
      clusterId = readId(bytes, pos);
      if (clusterId.id !== ID.CLUSTER) break;
      clusterSize = readVint(bytes, pos + clusterId.length);
    } catch {
      break;
    }
    const dataStart = pos + clusterId.length + clusterSize.length;
    let cursor = dataStart;
    let timecode = 0;
    const blocks = [];
    while (cursor < bytes.length) {
      let childId;
      let childSize;
      try {
        childId = readId(bytes, cursor);
        if (childId.id === ID.CLUSTER) break;
        childSize = readVint(bytes, cursor + childId.length);
      } catch {
        break;
      }
      if (childSize.unknown) break;
      const childData = cursor + childId.length + childSize.length;
      const childEnd = childData + childSize.value;
      if (childEnd > bytes.length) break;
      if (childId.id === ID.TIMECODE) {
        timecode = readUint(bytes, childData, childEnd);
      } else if (childId.id === ID.SIMPLE_BLOCK) {
        const track = readVint(bytes, childData);
        const relPos = childData + track.length;
        if (relPos + 3 <= childEnd) {
          const relative = readInt16(bytes, relPos);
          const flags = bytes[relPos + 2];
          const video = trackTypes.video.has(track.value);
          blocks.push({
            offset: cursor,
            end: childEnd,
            relPos,
            track: track.value,
            time: timecode + relative,
            video,
            keyframe: video && (flags & 0x80) !== 0
          });
        }
      } else if (childId.id === ID.BLOCK_GROUP) {
        let block = null;
        let hasReference = false;
        for (const grandChild of parseElements(bytes, childData, childEnd)) {
          if (grandChild.id === ID.BLOCK) {
            const track = readVint(bytes, grandChild.dataStart);
            const relPos = grandChild.dataStart + track.length;
            if (relPos + 2 <= grandChild.dataEnd) {
              block = {
                offset: cursor,
                end: childEnd,
                relPos,
                track: track.value,
                time: timecode + readInt16(bytes, relPos)
              };
            }
          } else if (grandChild.id === ID.REFERENCE_BLOCK) {
            hasReference = true;
          }
        }
        if (block) {
          const video = trackTypes.video.has(block.track);
          blocks.push({ ...block, video, keyframe: video && !hasReference });
        }
      }
      cursor = childEnd;
    }
    clusters.push({ offset: pos, timecode, blocks });
    pos = cursor;
  }
  return { segment, info, tracks, firstCluster, clusters, timecodeScale };
}

// Cluster-only scan for the live buffer. Pruning only needs cluster offsets and
// timestamps, so skip building a block object for every frame.
function parseClusterIndex(bytes) {
  const top = parseElements(bytes, 0, bytes.length);
  const segment = top.find((element) => element.id === ID.SEGMENT);
  if (!segment) throw new Error('This recording is not a valid WebM file.');
  const segmentChildren = parseElements(bytes, segment.dataStart, segment.dataEnd);
  const info = segmentChildren.find((element) => element.id === ID.INFO);
  const firstCluster = segmentChildren.find((element) => element.id === ID.CLUSTER);
  if (!firstCluster) throw new Error('The recording has not started yet.');
  const timecodeScale = parseTimecodeScale(bytes, info);
  const clusters = [];
  let pos = firstCluster.offset;
  while (pos < bytes.length) {
    let clusterId;
    let clusterSize;
    try {
      clusterId = readId(bytes, pos);
      if (clusterId.id !== ID.CLUSTER) break;
      clusterSize = readVint(bytes, pos + clusterId.length);
    } catch {
      break;
    }
    const dataStart = pos + clusterId.length + clusterSize.length;
    const dataEnd = clusterSize.unknown ? bytes.length : dataStart + clusterSize.value;
    if (dataEnd > bytes.length) break;
    let timecode = 0;
    let cursor = dataStart;
    while (cursor < dataEnd) {
      let childId;
      let childSize;
      try {
        childId = readId(bytes, cursor);
        if (childId.id === ID.CLUSTER) break;
        childSize = readVint(bytes, cursor + childId.length);
      } catch {
        break;
      }
      if (childSize.unknown) break;
      const childData = cursor + childId.length + childSize.length;
      const childEnd = childData + childSize.value;
      if (childEnd > dataEnd) break;
      if (childId.id === ID.TIMECODE) timecode = readUint(bytes, childData, childEnd);
      cursor = childEnd;
    }
    clusters.push({ offset: pos, timecode });
    if (clusterSize.unknown) {
      if (cursor <= pos) break;
      pos = cursor;
    } else {
      pos = dataEnd;
    }
  }
  return { segment, info, firstCluster, clusters, timecodeScale };
}

function writeVint(value) {
  let size = 1;
  while (value >= 2 ** (7 * size) - 1) size += 1;
  if (size > 8) throw new Error('Clip is too large.');
  const bytes = new Uint8Array(size);
  let rest = value;
  for (let i = size - 1; i >= 0; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  bytes[0] |= 1 << (8 - size);
  return bytes;
}

function writeSegmentSize(value) {
  const bytes = new Uint8Array(8);
  let rest = value;
  bytes[0] = 0x01;
  for (let i = 7; i >= 1; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return bytes;
}

function uintBytes(value) {
  if (!value) return new Uint8Array([0]);
  const out = [];
  let rest = value;
  while (rest > 0) {
    out.unshift(rest % 256);
    rest = Math.floor(rest / 256);
  }
  return new Uint8Array(out);
}

function concat(parts) {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function durationElement(ticks) {
  const bytes = new Uint8Array(11);
  bytes.set(ID_BYTES.DURATION, 0);
  bytes[2] = 0x88;
  new DataView(bytes.buffer).setFloat64(3, ticks, false);
  return bytes;
}

function buildInfo(bytes, infoElement, durationTicks) {
  if (!infoElement) throw new Error('This recording is missing its WebM header.');
  const kept = [];
  for (const child of parseElements(bytes, infoElement.dataStart, infoElement.dataEnd)) {
    if (child.id !== ID.DURATION) {
      kept.push(bytes.subarray(child.offset, child.dataEnd));
    }
  }
  const body = concat([...kept, durationElement(durationTicks)]);
  return concat([ID_BYTES.INFO, writeVint(body.length), body]);
}

function buildClusters(bytes, blocks, startTime) {
  const clusters = [];
  let clusterBase = 0;
  let current = [];
  const flush = () => {
    if (!current.length) return;
    const baseBytes = uintBytes(clusterBase);
    const base = new Uint8Array(4);
    base.set(baseBytes, 4 - Math.min(4, baseBytes.length));
    const timecode = concat([ID_BYTES.TIMECODE, new Uint8Array([0x84]), base]);
    const body = concat([timecode, ...current]);
    clusters.push(concat([ID_BYTES.CLUSTER, writeVint(body.length), body]));
    current = [];
  };
  for (const block of blocks) {
    const relative = block.time - startTime;
    if (relative < clusterBase || relative - clusterBase > 32000) {
      flush();
      clusterBase = relative;
    }
    const raw = new Uint8Array(bytes.subarray(block.offset, block.end));
    const patchAt = block.relPos - block.offset;
    const value = relative - clusterBase;
    raw[patchAt] = (value >> 8) & 0xff;
    raw[patchAt + 1] = value & 0xff;
    current.push(raw);
  }
  flush();
  return clusters;
}

function pickStart(allBlocks, seconds, tickMs) {
  const videoKeyframes = allBlocks
    .filter((block) => block.video && block.keyframe)
    .sort((a, b) => a.time - b.time);
  if (!videoKeyframes.length) {
    throw new Error('The video is still warming up. Wait a moment and try again.');
  }
  const lastTime = Math.max(...allBlocks.map((block) => block.time));
  const windowTicks = Math.max(1, (seconds * 1000) / tickMs);
  const target = lastTime - windowTicks;
  let start = null;
  for (const keyframe of videoKeyframes) {
    if (keyframe.time <= target) start = keyframe;
  }
  if (!start) start = videoKeyframes[0];
  let span = lastTime - start.time;
  if (span > windowTicks + 2000 / tickMs) {
    const inside = videoKeyframes.find((keyframe) => keyframe.time >= target);
    if (inside) {
      start = inside;
      span = lastTime - start.time;
    }
  }
  if (span <= 0) throw new Error('Not enough video has been buffered yet.');
  return { start, lastTime, span };
}

export function extractClip(bytesSource, seconds = 30) {
  const bytes = bytesSource instanceof Uint8Array ? bytesSource : new Uint8Array(bytesSource);
  const parsed = parseWebm(bytes);
  const allBlocks = parsed.clusters.flatMap((cluster) => cluster.blocks);
  if (!allBlocks.length) throw new Error('No video has been buffered yet.');
  const tickMs = parsed.timecodeScale / 1_000_000;
  const { start, lastTime, span } = pickStart(allBlocks, seconds, tickMs);
  const included = allBlocks
    .filter((block) => block.time >= start.time)
    .sort((a, b) => a.time - b.time || a.offset - b.offset);
  if (!included.length) throw new Error('No video has been buffered yet.');
  const durationTicks = lastTime - start.time;
  const info = buildInfo(bytes, parsed.info, durationTicks);
  const tracks = bytes.slice(parsed.tracks.offset, parsed.tracks.dataEnd);
  const clusters = buildClusters(bytes, included, start.time);
  const body = concat([info, tracks, ...clusters]);
  const ebmlHeader = bytes.slice(0, parsed.segment.offset);
  const out = concat([
    ebmlHeader,
    ID_BYTES.SEGMENT,
    writeSegmentSize(body.length),
    body
  ]);
  return {
    bytes: out,
    durationMs: Math.max(0, Math.round(durationTicks * tickMs)),
    bufferedMs: Math.max(0, Math.round(span * tickMs)),
    requestedSeconds: seconds
  };
}

export class WebmClipBuffer {
  constructor({ maxSeconds = 30, maxBytes = 320_000_000, mimeType = 'video/webm' } = {}) {
    this.maxSeconds = maxSeconds;
    this.maxBytes = maxBytes;
    this.mimeType = mimeType;
    this.parts = [];
    this.totalBytes = 0;
    this.startedAt = nowMs();
    this.lastPrune = 0;
    this.chain = Promise.resolve();
  }

  push(chunk) {
    this.chain = this.chain.then(async () => {
      const bytes = chunk instanceof Uint8Array
        ? chunk.slice()
        : new Uint8Array(await chunk.arrayBuffer());
      if (!bytes.length) return;
      this.parts.push(bytes);
      this.totalBytes += bytes.length;
      const sincePrune = nowMs() - this.lastPrune;
      const oldEnough = nowMs() - this.startedAt > (this.maxSeconds + 6) * 1000;
      const overCap = this.totalBytes > this.maxBytes;
      if (overCap || (oldEnough && sincePrune > 10000 && this.totalBytes > 2_000_000)) {
        await this.prune();
      }
    }).catch(() => {});
    return this.chain;
  }

  compact() {
    if (this.parts.length <= 1) {
      if (this.parts.length === 1 && this.parts[0].byteLength !== this.totalBytes) {
        this.parts = [this.parts[0].slice()];
      }
      return this.parts[0] || new Uint8Array(0);
    }
    const bytes = concat(this.parts);
    this.parts = [bytes];
    this.totalBytes = bytes.length;
    return bytes;
  }

  async prune() {
    const bytes = this.compact();
    if (!bytes.length) return;
    this.lastPrune = nowMs();
    let parsed;
    try {
      parsed = parseClusterIndex(bytes);
    } catch {
      return;
    }
    if (!parsed.clusters.length) return;
    const tickMs = parsed.timecodeScale / 1_000_000;
    const lastTime = parsed.clusters[parsed.clusters.length - 1].timecode;
    const keepTicks = ((this.maxSeconds + 6) * 1000) / tickMs;
    const cutoff = lastTime - keepTicks;
    if (cutoff <= 0) return;
    let index = parsed.clusters.findIndex((cluster) => cluster.timecode >= cutoff);
    if (index < 0) return;
    if (index > 0) index -= 1;
    const offset = parsed.clusters[index].offset;
    if (!offset) return;
    const kept = bytes.slice(offset);
    const header = bytes.slice(0, parsed.firstCluster.offset);
    this.parts = [header, kept];
    this.totalBytes = header.length + kept.length;
  }

  async build(seconds = 30) {
    await this.chain;
    const bytes = this.compact();
    if (!bytes.length) throw new Error('The replay buffer is still starting.');
    return extractClip(bytes, seconds);
  }

  clear() {
    this.parts = [];
    this.totalBytes = 0;
    this.startedAt = nowMs();
    this.lastPrune = 0;
    this.chain = Promise.resolve();
  }

  get bytes() {
    return this.totalBytes;
  }
}
