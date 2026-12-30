// A simple driver that follows the racing line. For tests and figures; the race bots come later.
import { atan2, cos, sin } from '../shared/dmath.ts';
import { ASSIST, ASSISTS_ALL, type CarParams, type CarState, type InputCmd, type RacingLine, type Track } from '../shared/types.ts';
import { WHEELBASE } from './params.ts';

/** Angle between the nose and the way the car travels, rad, positive when it slides to its right. */
function slideOf(c: CarState): number {
  const [x, y, z, w] = c.rot;
  const along = c.vel[0] * (1 - 2 * (y * y + z * z)) + c.vel[1] * 2 * (x * y + z * w) + c.vel[2] * 2 * (x * z - y * w);
  const side = c.vel[0] * 2 * (x * z + y * w) + c.vel[1] * 2 * (y * z - x * w) + c.vel[2] * (1 - 2 * (x * x + y * y));
  return along > 5 ? atan2(side, along) : 0;
}

/** Fills cmd. Looks a short way ahead and steers at that point of the line. */
export function drive(c: CarState, line: RacingLine, track: Track, p: Readonly<CarParams>, cmd: InputCmd, assists = ASSISTS_ALL): void {
  const speed = Math.sqrt(c.vel[0] * c.vel[0] + c.vel[2] * c.vel[2]);
  const q = c.rot;
  const nose = atan2(2 * (q[0] * q[2] - q[1] * q[3]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]));
  const ahead = 5 + speed * 0.22;
  const i = Math.floor((c.s + ahead) / track.step) % track.n;
  const gx = track.x[i] - sin(track.heading[i]) * line.offset[i] - c.pos[0];
  const gz = track.z[i] + cos(track.heading[i]) * line.offset[i] - c.pos[2];
  const cn = cos(nose), sn = sin(nose);
  const along = gx * cn + gz * sn, side = gz * cn - gx * sn;
  const bend = (2 * side) / (gx * gx + gz * gz); // the arc through the car and the point
  if (assists & ASSIST.steering && speed > 6) {
    // Asks for the share of the grip that this arc needs.
    const v2 = speed * speed;
    const most = p.gripFront * 0.85 * (9.81 + (0.6 * p.downforce * v2) / p.mass);
    cmd.steer = Math.max(-1, Math.min(1, (v2 * bend) / most));
  } else {
    const way = slideOf(c);
    // Turning at speed needs more lock than the arc alone: the tyres work at an angle.
    const angle = atan2(bend * (WHEELBASE + speed * speed * 0.0002), along > 0 ? 1 : 0.2) + (Math.abs(way) > 0.12 ? way * 0.8 : 0);
    cmd.steer = Math.max(-1, Math.min(1, angle / ((p.steerLock * Math.PI) / 180)));
  }
  const here = Math.floor((c.s + speed * 0.05) / track.step) % track.n;
  const want = line.speed[here];
  const soon = line.speed[(here + Math.floor(speed * 0.12)) % track.n];
  const err = want - speed;
  cmd.throttle = soon < speed - 0.5 ? 0 : Math.max(0, Math.min(1, 0.35 + err * 0.5));
  cmd.brake = err < 0 ? Math.min(1, -err * 0.35) : 0;
  if (!(assists & ASSIST.tractionFull)) {
    // Feeds the throttle by the slide it feels at the back.
    const loose = Math.max(c.wheels[2].slide, c.wheels[3].slide);
    if (loose > 0.8) cmd.throttle *= Math.max(0, 1 - (loose - 0.8) * 2.5);
  }
  if (!(assists & ASSIST.abs)) cmd.brake *= Math.min(0.85, 0.22 + speed * speed * 0.00011);
  if (cmd.brake > 0.02) cmd.throttle = 0;
  cmd.buttons = 0;
  cmd.assists = assists;
}
