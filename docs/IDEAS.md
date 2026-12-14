# OpenTrowel: ideas to do later

Ideas waiting to be built. Not started yet. When one is built, move it to the cost doc
and remove it from here.

## 1. Form creator

Users make their own custom forms in the app (for example a specialist recording sheet),
without editing `js/schema.js`.

## 2. Spatial layer creator

The same idea for GIS: users make their own survey layers in the app (name, point/line/polygon,
attribute fields), and they appear on the Site plan and in QGIS.

## 3. Earthwork survey

Points recorded automatically along the walked path, building up a grid of points
to make a DEM or TIN of the earthworks.

To think about when this is planned:
- A phone's GPS height is only good to several metres, so this needs an RTK / GNSS receiver
  (as used with QField) to be useful for earthworks.
- It could build on the fieldwalking route tracking, which already records the walked path.
