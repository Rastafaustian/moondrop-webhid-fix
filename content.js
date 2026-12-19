(() => {
  'use strict';

  const VID = 0x35d8;
  const PID = 0x0133;
  const REPORT_ID = 0x4b;
  const REPORT_SIZE = 64;

  function isGM(d) {
    return !!d && d.vendorId === VID && d.productId === PID;
  }

  function hasReport(d, id) {
    if (!d || !d.collections) return false;
    return d.collections.some(c => {
      const lists = [c.inputReports, c.outputReports, c.featureReports];
      return lists.some(list => (list || []).some(r => r.reportId === id));
    });
  }

  function isControlInterface(d) {
    if (!isGM(d) || !d.collections) return false;
    return d.collections.some(c => c.usagePage === 0xff02 && c.usage === 0x0002);
  }

  function toBytes(data) {
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    return new Uint8Array(data);
  }

  // 1) Make the WebHID picker only offer the control interface (interface 3),
  //    not the consumer/media-key interface with the same VID/PID/name.
  const hid = navigator.hid;
  if (hid) {
    const hidProto = Object.getPrototypeOf(hid);
    const origRequestDevice = hidProto.requestDevice;
    hidProto.requestDevice = function (options = {}) {
      const filters = Array.isArray(options.filters) ? options.filters : [];
      const hasGM = filters.some(f => f.vendorId === VID && f.productId === PID);
      if (hasGM) {
        const patchedFilters = filters.map(f => {
          if (f.vendorId === VID && f.productId === PID) {
            return { ...f, usagePage: 0xff02, usage: 0x0002 };
          }
          return f;
        });
        options = { ...options, filters: patchedFilters };
      }
      return origRequestDevice.call(this, options);
    };

    const origGetDevices = hidProto.getDevices;
    hidProto.getDevices = async function () {
      const devices = await origGetDevices.call(this);
      return devices.filter(d => !isGM(d) || isControlInterface(d));
    };
  }

  if (typeof HIDDevice === 'undefined') return;

  // 2) Translate sendReport(0x4B, payload) into the dongle's unnumbered
  //    64-byte report: byte 0 is 0x4B (also the protocol frame header).
  const origSendReport = HIDDevice.prototype.sendReport;
  HIDDevice.prototype.sendReport = function (reportId, data) {
    if (isControlInterface(this) && !hasReport(this, REPORT_ID) && reportId === REPORT_ID) {
      const src = toBytes(data);
      if (src.byteLength > REPORT_SIZE - 1) {
        return Promise.reject(new TypeError(`Payload too large for unnumbered report: ${src.byteLength}`));
      }
      const out = new Uint8Array(REPORT_SIZE);
      out[0] = REPORT_ID;
      out.set(src, 1);
      return origSendReport.call(this, 0, out);
    }
    return origSendReport.apply(this, arguments);
  };

  // 3) Translate incoming unnumbered reports back to report ID 0x4B with the
  //    0x4B header stripped, matching what the site expects for numbered HID.
  const wrappedListeners = new WeakMap();
  const origAdd = HIDDevice.prototype.addEventListener;
  const origRemove = HIDDevice.prototype.removeEventListener;

  HIDDevice.prototype.addEventListener = function (type, listener, options) {
    if (type === 'inputreport' && isControlInterface(this) && !hasReport(this, REPORT_ID) && typeof listener === 'function') {
      const wrapped = function (event) {
        try {
          const d = event && event.data;
          if (event && event.reportId === 0 && d && d.byteLength >= 2 && d.getUint8(0) === REPORT_ID) {
            const shifted = new DataView(d.buffer, d.byteOffset + 1, d.byteLength - 1);
            const synthetic = {
              type: 'inputreport',
              device: event.device,
              reportId: REPORT_ID,
              data: shifted,
              target: event.target,
              currentTarget: event.currentTarget,
              timeStamp: event.timeStamp,
              bubbles: false,
              cancelable: false,
              defaultPrevented: false,
              preventDefault() {},
              stopPropagation() {},
              stopImmediatePropagation() {}
            };
            return listener.call(this, synthetic);
          }
        } catch (e) {
          console.error('[moondrop-hid-fix] inputreport translation failed', e);
        }
        return listener.call(this, event);
      };
      let map = wrappedListeners.get(this);
      if (!map) wrappedListeners.set(this, (map = new Map()));
      map.set(listener, wrapped);
      return origAdd.call(this, type, wrapped, options);
    }
    return origAdd.apply(this, arguments);
  };

  HIDDevice.prototype.removeEventListener = function (type, listener, options) {
    if (type === 'inputreport' && typeof listener === 'function') {
      const map = wrappedListeners.get(this);
      const wrapped = map && map.get(listener);
      if (wrapped) {
        map.delete(listener);
        return origRemove.call(this, type, wrapped, options);
      }
    }
    return origRemove.apply(this, arguments);
  };
})();
