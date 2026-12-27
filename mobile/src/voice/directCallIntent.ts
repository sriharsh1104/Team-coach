/** Set just before a 1-on-1 join so the voice socket can tell the server
 *  whether this outgoing call should ring the other person as video. */
let video = false;

export function setDirectCallVideo(next: boolean) {
  video = next;
}

export function isDirectCallVideo() {
  return video;
}
