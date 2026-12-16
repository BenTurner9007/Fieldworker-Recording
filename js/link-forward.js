// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// A client's login link (made on the web map: Clients… → Login link) should open the web map.
// If Supabase sends it to the app's home page instead (its Site URL), pass it on, before the
// app's own sign-in reads it.
(function () {
  var h = location.hash;
  if (/[#&]access_token=/.test(h) && /[#&]type=(invite|recovery)\b/.test(h)) location.replace('webgis.html' + h);
}());
