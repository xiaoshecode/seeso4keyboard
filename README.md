# seeso4keyboard · 眼动辅助输入

普适计算中的无障碍交互项目，面向上肢运动受限、难以使用实体键盘的用户。项目实现眼动打字的视线输入端。它从普通摄像头获取画面，通过 SeeSo 跟踪视线，把有效视线样本转换为可供键位映射的屏幕坐标。

基于 VisualCamp 的 Windows C++ 示例扩展，加入五点校准参数的保存与复用、带双时间戳的有效视线 CSV 和本地视频记录。[上游示例](https://github.com/visualcamp/seeso-sample-windows) · [在线文档](https://xiaoshecode.github.io/xiaoshecode/repos/seeso4keyboard/)

## 视线数据怎样产生

| 环节 | 代码与行为 |
| --- | --- |
| 摄像头采集 | [采集线程](camera_thread.cc) 用 OpenCV 读取 BGR 帧。帧回调分别更新预览并把 RGB 帧与单调时钟毫秒值送入 SDK。[回调连接](main.cpp) |
| 五点校准 | 按 `C` 启动校准。校准事件控制校准点和提示的显示，结果保存到 `calibration_data.txt`，供下次启动载入。[校准事件](tracker_manager.cc) · [结果保存](main.cpp) |
| 坐标映射 | 用主显示器的物理尺寸和像素尺寸构造 SeeSo 坐标转换器。SDK 输出屏幕像素坐标，绘制前再减去窗口位置偏移。[转换与回调](tracker_manager.cc) · [SeeSo C++ 坐标文档](https://docs.eyedid.ai/docs/Legacy%20SeeSo/document/gaze-coordinate-cpp/) |
| 实时反馈 | OpenCV 窗口叠加摄像头预览和有效视线点。跟踪失败时沿用上个显示位置并改为红色。采集、SDK 回调与 UI 绘制之间通过信号和互斥锁传递数据。[事件连接](simple_signal.h) · [绘制](view.cc) |
| 样本记录 | 在已有校准且 SDK 报告跟踪成功时，把屏幕坐标和两个时间戳写入 CSV。视频由摄像头线程另存为 AVI。[视线记录](tracker_manager.cc) · [CSV 写入](utils/CSVLogger.hpp) |

眼动打字时，屏幕坐标可用于判断视线落入哪个以屏幕像素定义的键区。键区布局、注视停留确认和字符提交属于上层交互逻辑。

## Windows 构建与运行

需要 C++11 编译器、CMake、兼容旧版示例的 SeeSo Windows SDK、OpenCV 和 SeeSo 授权。[SeeSo Console](https://manage.seeso.io/)

在仓库根目录提供 `opencv/` 和 `seeso/`，并为两者提供 `CMakeLists.txt` 包装文件。包装需要分别导出 CMake target `opencv`、`seeso`，为其提供头文件与链接信息，并向父目录提供 `OPENCV_DLL`、`SEESO_DLL` 运行时 DLL 路径。SDK 由本地提供。

```powershell
cmake -S . -B build/app
cmake --build build/app --config Release
$env:SEESO_LICENSE_KEY = '由 SeeSo 签发的本机密钥'
.\build\app\Release\seeso_windows.exe
```

程序默认打开摄像头 0，按 `C` 校准，按 `Esc` 退出。默认坐标转换假定摄像头在主显示器上方居中。生成文件写在运行目录，运行目录需有写权限。旧提交曾包含开发授权值，历史记录保留，旧授权的撤销与轮换由账户维护者在供应商控制台处理。

## 输出

| 文件 | 内容 |
| --- | --- |
| `calibration_data.txt` | 五点校准返回的数据，每行一个浮点数，供下次启动载入 |
| `gaze.csv` | 每次启动重新创建，包含通过校准状态与跟踪状态检查的视线样本 |
| `recording-时间戳.avi` | 摄像头画面，使用 MJPG 编码 |

`gaze.csv` 的列如下。两个时间戳来自不同的时钟，屏幕坐标可直接用于键区映射。

| 列 | 含义 |
| --- | --- |
| `timestamp` | 记录视线回调时的系统时间，单位为微秒 |
| `seeso_timestamp` | SDK 回调提供的帧时间戳，送帧时使用单调时钟毫秒值 |
| `seeso_x`、`seeso_y` | 映射后的屏幕像素坐标，在应用窗口偏移前记录 |

完成校准时会写入单字段 `Calibration Finished` 事件。读取四列视线样本时可跳过这一事件行。

## 独立验证

同步、信号断开和 CSV 转义的回归测试可以独立于 SeeSo 和 OpenCV 运行。

```sh
cmake -S . -B build/support -DSEESO_SUPPORT_TESTS_ONLY=ON
cmake --build build/support --config Release
ctest --test-dir build/support -C Release --output-on-failure
```

独立回归已在 MSVC 和 macOS Clang 验证。完整的摄像头、SeeSo 回调与 GUI 联调需要 Windows 和匹配的 SDK。
