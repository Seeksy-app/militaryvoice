Google MediaPipe's face models, used to find faces and measure how open the eyes and mouth are (agent/faces.ts). They can't tell who
somebody is. Copyright The MediaPipe Authors, Apache License 2.0 (LICENSE, beside this file).

Changed by us on 23 Dec 2026: converted from TensorFlow Lite to ONNX with tf2onnx 1.18.0, opset 17. Answers within 0.02% of the originals.

- detect.onnx: blaze_face_full_range.tflite (huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Full-Range), sha256 3698b18f…2b181b
- mesh.onnx, blend.onnx: face_landmarks_detector.tflite and face_blendshapes.tflite from face_landmarker.task (float16/1), sha256 64184e22…0bc9ff
