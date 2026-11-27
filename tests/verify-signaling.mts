import assert from 'node:assert/strict';
import { SignalingStore } from '../shared/signalingCore.ts';

function runTests() {
  const store = new SignalingStore();
  const baseTime = 1_700_000_000_000;

  // 1. LAN peer discovery within same networkId
  const hbA = store.heartbeat({
    peerId: 'aaaa1111-0000-4000-8000-000000000001',
    name: 'Windows PC',
    deviceType: 'desktop',
    networkId: 'local-lan',
    now: baseTime,
  });
  assert.equal(hbA.lanPeers.length, 0);

  const hbB = store.heartbeat({
    peerId: 'bbbb2222-0000-4000-8000-000000000002',
    name: 'iPhone',
    deviceType: 'mobile',
    networkId: 'local-lan',
    now: baseTime + 500,
  });
  assert.equal(hbB.lanPeers.length, 1);
  assert.equal(hbB.lanPeers[0].id, 'aaaa1111-0000-4000-8000-000000000001');

  // 2. Different networkId should not appear in LAN discovery unless in same room
  const hbC = store.heartbeat({
    peerId: 'cccc3333-0000-4000-8000-000000000003',
    name: 'MacBook',
    deviceType: 'desktop',
    networkId: 'remote-net-hash',
    roomId: 'ROOM99',
    now: baseTime + 600,
  });
  assert.equal(hbC.lanPeers.length, 0);
  assert.equal(hbC.roomPeers.length, 0);

  const hbAInRoom = store.heartbeat({
    peerId: 'aaaa1111-0000-4000-8000-000000000001',
    name: 'Windows PC',
    deviceType: 'desktop',
    networkId: 'local-lan',
    roomId: 'ROOM99',
    now: baseTime + 700,
  });
  assert.equal(hbAInRoom.roomPeers.length, 1);
  assert.equal(hbAInRoom.roomPeers[0].id, 'cccc3333-0000-4000-8000-000000000003');
  assert.equal(hbAInRoom.roomPeers[0].sameLan, false);

  // 3. Signal routing via 8-char UUID prefix and ACK deletion
  const sendRes = store.sendSignal(
    {
      action: 'send',
      from: 'aaaa1111-0000-4000-8000-000000000001',
      fromName: 'Windows PC',
      fromDeviceType: 'desktop',
      to: 'bbbb2222',
      type: 'offer',
      payload: { type: 'offer', sdp: 'v=0\r\n' },
    },
    baseTime + 800,
  );
  assert.equal(sendRes.ok, true);
  if (sendRes.ok) {
    assert.equal(sendRes.deliveredTo, 'bbbb2222-0000-4000-8000-000000000002');
  }

  const hbBWithSig = store.heartbeat({
    peerId: 'bbbb2222-0000-4000-8000-000000000002',
    name: 'iPhone',
    deviceType: 'mobile',
    networkId: 'local-lan',
    now: baseTime + 900,
  });
  assert.equal(hbBWithSig.signals.length, 1);
  assert.equal(hbBWithSig.signals[0].type, 'offer');

  // ACK removes signal
  const ackId = hbBWithSig.signals[0].id;
  const hbBAfterAck = store.heartbeat({
    peerId: 'bbbb2222-0000-4000-8000-000000000002',
    name: 'iPhone',
    deviceType: 'mobile',
    networkId: 'local-lan',
    ackIds: [ackId],
    now: baseTime + 1000,
  });
  assert.equal(hbBAfterAck.signals.length, 0);

  // 4. TTL expiration prunes stale peers
  const hbAfterTtl = store.heartbeat({
    peerId: 'aaaa1111-0000-4000-8000-000000000001',
    name: 'Windows PC',
    deviceType: 'desktop',
    networkId: 'local-lan',
    roomId: 'ROOM99',
    now: baseTime + 35_000,
  });
  assert.equal(hbAfterTtl.lanPeers.length, 0);
  assert.equal(hbAfterTtl.roomPeers.length, 0);

  console.log('All signaling unit tests passed!');
}

runTests();
