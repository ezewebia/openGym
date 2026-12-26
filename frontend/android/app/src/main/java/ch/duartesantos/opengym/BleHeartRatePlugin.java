package ch.duartesantos.opengym;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Native BLE Heart Rate Monitor plugin for chest straps (Polar H9/H10, Garmin, etc.)
 * implementing the standard Bluetooth SIG Heart Rate Service (0x180D / 0x2A37).
 */
@CapacitorPlugin(
    name = "BleHeartRate",
    permissions = {
        @Permission(
            alias = "ble",
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            }
        ),
        @Permission(
            alias = "bleLegacy",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION
            }
        )
    }
)
public class BleHeartRatePlugin extends Plugin {
    private static final UUID HR_SERVICE_UUID = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb");
    private static final UUID HR_MEASUREMENT_UUID = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb");
    private static final UUID CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, JSObject> foundDevices = new LinkedHashMap<>();
    private BluetoothLeScanner activeScanner;
    private ScanCallback activeScanCallback;
    private BluetoothGatt gatt;

    private String permAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "ble" : "bleLegacy";
    }

    private boolean hasBlePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
                && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager mgr = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return mgr != null ? mgr.getAdapter() : null;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BluetoothAdapter ad = adapter();
        JSObject ret = new JSObject();
        ret.put("available", ad != null && getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE));
        ret.put("enabled", ad != null && ad.isEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void scan(PluginCall call) {
        if (!hasBlePermissions()) {
            requestPermissionForAlias(permAlias(), call, "onScanPerms");
            return;
        }
        startScanInternal(call);
    }

    @PermissionCallback
    private void onScanPerms(PluginCall call) {
        if (getPermissionState(permAlias()) == PermissionState.GRANTED || hasBlePermissions()) {
            startScanInternal(call);
        } else {
            call.reject("Bluetooth permission denied");
        }
    }

    @SuppressLint("MissingPermission")
    private void startScanInternal(PluginCall call) {
        BluetoothAdapter ad = adapter();
        if (ad == null || !ad.isEnabled()) {
            call.reject("Bluetooth is off or unavailable");
            return;
        }
        stopScanInternal();
        foundDevices.clear();
        activeScanner = ad.getBluetoothLeScanner();
        if (activeScanner == null) {
            call.reject("BLE scanner unavailable");
            return;
        }

        int durationMs = Math.max(2000, Math.min(12000, call.getInt("durationMs", 5000)));
        ScanFilter filter = new ScanFilter.Builder().setServiceUuid(new ParcelUuid(HR_SERVICE_UUID)).build();
        ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();

        activeScanCallback = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                BluetoothDevice dev = result.getDevice();
                if (dev == null || dev.getAddress() == null) return;
                String addr = dev.getAddress();
                if (!foundDevices.containsKey(addr)) {
                    String name = dev.getName();
                    if (name == null || name.isEmpty()) name = "HR Sensor";
                    JSObject obj = new JSObject();
                    obj.put("address", addr);
                    obj.put("name", name);
                    obj.put("rssi", result.getRssi());
                    foundDevices.put(addr, obj);
                    notifyListeners("deviceFound", obj);
                }
            }
        };

        activeScanner.startScan(Collections.singletonList(filter), settings, activeScanCallback);
        mainHandler.postDelayed(() -> {
            stopScanInternal();
            JSArray arr = new JSArray();
            for (JSObject o : foundDevices.values()) arr.put(o);
            JSObject ret = new JSObject();
            ret.put("devices", arr);
            call.resolve(ret);
        }, durationMs);
    }

    @SuppressLint("MissingPermission")
    private void stopScanInternal() {
        if (activeScanner != null && activeScanCallback != null) {
            try {
                activeScanner.stopScan(activeScanCallback);
            } catch (Exception ignored) {}
        }
        activeScanCallback = null;
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("address");
        if (address == null || address.isEmpty()) {
            call.reject("Device address required");
            return;
        }
        if (!hasBlePermissions()) {
            requestPermissionForAlias(permAlias(), call, "onConnectPerms");
            return;
        }
        connectInternal(address, call);
    }

    @PermissionCallback
    private void onConnectPerms(PluginCall call) {
        if (getPermissionState(permAlias()) == PermissionState.GRANTED || hasBlePermissions()) {
            connectInternal(call.getString("address"), call);
        } else {
            call.reject("Bluetooth permission denied");
        }
    }

    @SuppressLint("MissingPermission")
    private void connectInternal(String address, PluginCall call) {
        stopScanInternal();
        disconnectInternal();
        BluetoothAdapter ad = adapter();
        if (ad == null || !ad.isEnabled()) {
            call.reject("Bluetooth is off");
            return;
        }
        BluetoothDevice device = ad.getRemoteDevice(address);
        if (device == null) {
            call.reject("Device not found");
            return;
        }
        emitState("connecting", address);
        gatt = device.connectGatt(getContext(), false, new BluetoothGattCallback() {
            @Override
            public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                    emitState("connected", address);
                    g.discoverServices();
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    emitState("disconnected", address);
                    disconnectInternal();
                }
            }

            @Override
            public void onServicesDiscovered(BluetoothGatt g, int status) {
                if (status != BluetoothGatt.GATT_SUCCESS) return;
                BluetoothGattService svc = g.getService(HR_SERVICE_UUID);
                if (svc == null) return;
                BluetoothGattCharacteristic ch = svc.getCharacteristic(HR_MEASUREMENT_UUID);
                if (ch == null) return;
                g.setCharacteristicNotification(ch, true);
                BluetoothGattDescriptor desc = ch.getDescriptor(CCCD_UUID);
                if (desc != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        g.writeDescriptor(desc, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    } else {
                        desc.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                        g.writeDescriptor(desc);
                    }
                }
            }

            @Override
            public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch) {
                handleHrValue(ch.getValue());
            }

            @Override
            public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch, byte[] value) {
                handleHrValue(value);
            }
        }, BluetoothDevice.TRANSPORT_LE);

        JSObject ret = new JSObject();
        ret.put("connecting", true);
        call.resolve(ret);
    }

    private void handleHrValue(byte[] data) {
        if (data == null || data.length < 2) return;
        int flags = data[0] & 0xFF;
        boolean is16Bit = (flags & 0x01) != 0;
        int bpm;
        if (is16Bit && data.length >= 3) {
            bpm = (data[1] & 0xFF) | ((data[2] & 0xFF) << 8);
        } else {
            bpm = data[1] & 0xFF;
        }
        if (bpm < 25 || bpm > 250) return;
        JSObject ev = new JSObject();
        ev.put("bpm", bpm);
        ev.put("ts", System.currentTimeMillis());
        notifyListeners("hrSample", ev);
    }

    private void emitState(String state, String address) {
        JSObject ev = new JSObject();
        ev.put("state", state);
        if (address != null) ev.put("address", address);
        notifyListeners("connectionState", ev);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        stopScanInternal();
        disconnectInternal();
        emitState("disconnected", null);
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    private void disconnectInternal() {
        if (gatt != null) {
            try {
                gatt.disconnect();
                gatt.close();
            } catch (Exception ignored) {}
            gatt = null;
        }
    }

    @PluginMethod
    public void startNotification(PluginCall call) {
        sendServiceAction(CardioTimerService.ACTION_START, call.getString("title", "Cardio"), call.getString("text", ""), true);
        call.resolve();
    }

    @PluginMethod
    public void updateNotification(PluginCall call) {
        sendServiceAction(CardioTimerService.ACTION_UPDATE, call.getString("title", "Cardio"), call.getString("text", ""), false);
        call.resolve();
    }

    @PluginMethod
    public void stopNotification(PluginCall call) {
        sendServiceAction(CardioTimerService.ACTION_STOP, null, null, false);
        call.resolve();
    }

    private void sendServiceAction(String action, String title, String text, boolean foreground) {
        try {
            android.content.Intent i = new android.content.Intent(getContext(), CardioTimerService.class);
            i.setAction(action);
            if (title != null) i.putExtra(CardioTimerService.EXTRA_TITLE, title);
            if (text != null) i.putExtra(CardioTimerService.EXTRA_TEXT, text);
            if (foreground && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(i);
            } else {
                getContext().startService(i);
            }
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        stopScanInternal();
        disconnectInternal();
        super.handleOnDestroy();
    }
}
