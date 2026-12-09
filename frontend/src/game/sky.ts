import * as THREE from 'three';

// Position of the moon in the night panorama (fraction of width / height), measured on the image.
const MOON_U = 0.924, MOON_V = 0.223;
/** Compass direction the moon is turned toward: north (-Z), behind the street seen from the bunker's main window. */
const MOON_AZIMUTH = -Math.PI / 2;
/** The panorama is a fairly bright navy; darkened for the mood (multiplies the texture). */
const NIGHT_TINT = new THREE.Color(0x9aa3c4), BLOOD_TINT = new THREE.Color(0xa83a32);
/** Horizon colour of the tinted panorama: the fog fades the ground and far decor into it. */
export const NIGHT_HORIZON = new THREE.Color(0x1f2747), BLOOD_HORIZON = new THREE.Color(0x2a0b0b);

/**
 * Night sky dome: the panorama on an inverted sphere that follows the camera, drawn first,
 * outside the fog (the camera's far plane is 200 m, the dome 170 m).
 */
export function createSky(tex: THREE.Texture | null) {
  const geo = new THREE.SphereGeometry(170, 48, 24);
  geo.scale(-1, 1, 1); // seen from inside without mirroring the image
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: tex ? NIGHT_TINT.clone() : NIGHT_HORIZON.clone(), fog: false, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1; mesh.frustumCulled = false;

  // image column u faces the azimuth 2πu (x = cos, z = sin); turn the dome so the moon faces MOON_AZIMUTH
  mesh.rotation.y = 2 * Math.PI * MOON_U - MOON_AZIMUTH;
  const theta = MOON_V * Math.PI; // from the zenith
  const moonDir = new THREE.Vector3(Math.cos(MOON_AZIMUTH) * Math.sin(theta), Math.cos(theta), Math.sin(MOON_AZIMUTH) * Math.sin(theta)).normalize();

  return {
    mesh, moonDir,
    /** Follow the camera and blend toward the blood tint (k = 0 normal, 1 dog round). */
    update(camPos: THREE.Vector3, k: number) {
      mesh.position.copy(camPos);
      if (tex) mat.color.copy(NIGHT_TINT).lerp(BLOOD_TINT, k);
      else mat.color.copy(NIGHT_HORIZON).lerp(BLOOD_HORIZON, k);
    },
  };
}
