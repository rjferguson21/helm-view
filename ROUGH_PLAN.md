* I'd like to create a web application that allows you to 'explore' a helm chart by adjusting the values (typically with test values.yaml) to see what resources are created and how they are created.
* Similar to what kat does - https://github.com/MacroPower/kat
* I'd like it to be a split view UI with one side a yaml code editor and the other side a list of rendered manifests that you can click on to view/preview the yaml.
* The resources should re-render when changes are made to the values on the left.
* Use https://repo1.dso.mil/big-bang/product/packages/bb-common as a test helm chart
* The API side can exec or run commands for now to render helm templates